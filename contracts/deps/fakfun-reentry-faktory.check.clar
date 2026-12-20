;; GENERATED for clarinet check only: the real contract is contracts/fakfun-reentry-faktory.clar
;; fakfun-reentry-faktory
;; Re-entry for FAKFUN after the sbtc-fakfun-amm-lp-v1 drain. Deployed BEFORE the new FAKFUN token.
;;
;; 1. For ENTRY_BLOCKS (~10 days), each seller after the drain (QUOTAS, generated from snapshot/reentry.json)
;;    may pay, once, exactly what they received when they sold, in sats (sells into the Bitflow STX pool: their STX
;;    at 386 sats per STX, fixed in the quota, so this contract only ever takes sats).
;;    Every sat the white hats recovered (they pay their own gas) is paid in with fund-rescue, also before the deadline.
;; 2. At the deadline every sat sits here and the amount is final. This contract only ever holds sats, never FAKFUN.
;; 3. The new FAKFUN token is deployed (1,000M), and in that one deploy: it mints the snapshot holders and each
;;    seller who paid here (the FAKFUN they sold), calls release-to-pool (every sat goes straight to
;;    fakfun-faktory-pool-v3), mints the pool the FAKFUN that pairs with those sats at the pre-hack price
;;    (13,636,298 sats for 34,377,316,548,982,242 FAKFUN units, Charisma pool reserves at block 9,642,397; see
;;    fakfun-for-sats) and opens it (its LP goes to the burn address), then mints the rest to fakfun-single-faktory
;;    and opens it. Nobody holds the funds in between.
;; If nothing is released by REFUND_AFTER, everyone takes back the sats they paid.

(define-constant OWNER tx-sender)
(define-constant SBTC 'SM3VDXK3WZZSA84XXFKAFAF15NNZX32CTSG82JFQ4.sbtc-token)
;; deployed after this contract: the token calls release-to-pool from its deploy, the sats go straight to the pool
(define-constant TOKEN .fakfun-faktory-v2)
(define-constant POOL .fakfun-faktory-pool-v3)

(define-constant ENTRY_BLOCKS u0) ;; burn blocks, ~10 days
(define-constant REFUND_BLOCKS u4320) ;; burn blocks after the deadline, ~30 days
(define-constant DEADLINE (+ burn-block-height ENTRY_BLOCKS))
(define-constant REFUND_AFTER (+ DEADLINE REFUND_BLOCKS))

;; pre-hack price: Charisma pool reserves at block 9,642,397
(define-constant REF_SATS u13636298)
(define-constant REF_FAKFUN u34377316548982242)

;; the only wallets that may call fund-rescue: white-hat.id, white-hat.btc, white-hat-3.btc
(define-constant WHITE_HATS (list
  'SP22A5S8P4F56H6ND2XZDSYTJ3VWXP8BERX2CGG2E
  'SP22PWGQRHTTYS3V22EP2FZ98NNN4R5JTK0NW82F2
  'SP2SD2W4AQF4G6AA8HH0WV5HAHRP2KY2P0ZZDDGWC))

;; what they recovered from the FAKFUN pool: 1,483,584 (white-hat.id) + 899,588 (white-hat.btc) sats
(define-constant RESCUE_MAX u2383172)

;; the 1,000M must hold the holders, every seller who paid AND the FAKFUN that pairs with all the sats at the
;; pre-hack price, so the pool opens at exactly that price: reenter refuses a seller who no longer fits.
(define-constant MAX u100000000000000000)
(define-constant HOLDERS u27848022615559933) ;; toHolders of the token (final snapshot)

(define-constant ERR_UNAUTHORIZED (err u401))
(define-constant ERR_NOT_ON_LIST (err u402))
(define-constant ERR_ALREADY_PAID (err u403))
(define-constant ERR_CLOSED (err u404))
(define-constant ERR_NOT_YET (err u405))
(define-constant ERR_RELEASED (err u406))
(define-constant ERR_NOTHING (err u409))
(define-constant ERR_REFUNDS_OPEN (err u410))
(define-constant ERR_RESCUE_MAX (err u411))
(define-constant ERR_FULL (err u412))

;; who may re-enter, for how much FAKFUN, for how many sats
(define-map quotas principal { fakfun: uint, sats: uint })
(define-map paid principal bool)
(define-map refunded principal bool)
(define-map rescue-funds principal uint)

(define-data-var sats-paid uint u0)
(define-data-var fakfun-bought uint u0)
(define-data-var rescue-sats uint u0)
(define-data-var released bool false)

(define-private (load (q { who: principal, fakfun: uint, sats: uint }))
  (map-insert quotas (get who q) { fakfun: (get fakfun q), sats: (get sats q) })
)

;; ---- 1. re-entry, before the deadline ----

(define-public (reenter)
  (let (
      (who tx-sender)
      (q (unwrap! (map-get? quotas who) ERR_NOT_ON_LIST))
      (fakfun (+ (var-get fakfun-bought) (get fakfun q)))
      (sats (+ (var-get sats-paid) (get sats q)))
    )
    (asserts! (< burn-block-height DEADLINE) ERR_CLOSED)
    (asserts! (map-insert paid who true) ERR_ALREADY_PAID)
    ;; holders + sellers in + the FAKFUN pairing with their sats and the full rescue must stay within the 1,000M
    (asserts! (<= (+ HOLDERS fakfun (fakfun-for-sats (+ sats RESCUE_MAX))) MAX) ERR_FULL)
    (try! (contract-call? SBTC transfer (get sats q) who current-contract none))
    (var-set sats-paid sats)
    (var-set fakfun-bought fakfun)
    (print { type: "reenter", who: who, fakfun: (get fakfun q), sats: (get sats q) })
    (ok q)
  )
)

;; every sat the white hats recovered (they pay their own gas): only the 3 white-hat wallets, until the deadline,
;; at most RESCUE_MAX in total; refundable like the rest. Not open to anyone: each extra sat takes FAKFUN out of the
;; 1,000M for the pool, so the amount must be the recovered sats and nothing else.
(define-public (fund-rescue (amount uint))
  (begin
    (asserts! (is-some (index-of? WHITE_HATS tx-sender)) ERR_UNAUTHORIZED)
    (asserts! (< burn-block-height DEADLINE) ERR_CLOSED)
    (asserts! (> amount u0) ERR_NOTHING)
    (asserts! (<= (+ (var-get rescue-sats) amount) RESCUE_MAX) ERR_RESCUE_MAX)
    (try! (contract-call? SBTC transfer amount tx-sender current-contract none))
    (map-set rescue-funds tx-sender (+ (default-to u0 (map-get? rescue-funds tx-sender)) amount))
    (var-set rescue-sats (+ (var-get rescue-sats) amount))
    (print { type: "fund-rescue", who: tx-sender, amount: amount })
    (ok amount)
  )
)

;; ---- 2/3. the token's deploy takes every sat to the pool ----

(define-read-only (get-pool-sats)
  (+ u100000 (var-get sats-paid) (var-get rescue-sats))
)

;; FAKFUN units that pair with `sats` at the pre-hack price
(define-read-only (fakfun-for-sats (sats uint))
  (/ (* sats REF_FAKFUN) REF_SATS)
)

(define-public (release-to-pool)
  (let ((sats (get-pool-sats)))
    ;; only the new token, from its deploy (sent by the owner), which then initializes the pool with these sats
    (asserts! (is-eq contract-caller TOKEN) ERR_UNAUTHORIZED)
    (asserts! (is-eq tx-sender OWNER) ERR_UNAUTHORIZED)
    (asserts! (>= burn-block-height DEADLINE) ERR_NOT_YET)
    (asserts! (< burn-block-height REFUND_AFTER) ERR_REFUNDS_OPEN)
    (asserts! (not (var-get released)) ERR_RELEASED)
    (var-set released true)
    (and false
      (try! (as-contract? ((with-ft SBTC "sbtc-token" sats))
        (try! (contract-call? SBTC transfer sats current-contract POOL none)))))
    (print { type: "release-to-pool", sats: sats, pool-fakfun: (fakfun-for-sats sats), to: POOL,
             sats-paid: (var-get sats-paid), rescue-sats: (var-get rescue-sats) })
    (ok sats)
  )
)

;; ---- refunds, only if nothing was released by REFUND_AFTER ----

(define-public (refund)
  (let (
      (who tx-sender)
      (sats (get sats (unwrap! (map-get? quotas who) ERR_NOT_ON_LIST)))
    )
    (asserts! (>= burn-block-height REFUND_AFTER) ERR_NOT_YET)
    (asserts! (not (var-get released)) ERR_RELEASED)
    (asserts! (default-to false (map-get? paid who)) ERR_NOTHING)
    (asserts! (map-insert refunded who true) ERR_ALREADY_PAID)
    (try! (as-contract? ((with-ft SBTC "sbtc-token" sats))
      (try! (contract-call? SBTC transfer sats current-contract who none))))
    (print { type: "refund", who: who, sats: sats })
    (ok sats)
  )
)

(define-public (refund-rescue)
  (let ((who tx-sender) (amount (default-to u0 (map-get? rescue-funds who))))
    (asserts! (>= burn-block-height REFUND_AFTER) ERR_NOT_YET)
    (asserts! (not (var-get released)) ERR_RELEASED)
    (asserts! (> amount u0) ERR_NOTHING)
    (map-delete rescue-funds who)
    (try! (as-contract? ((with-ft SBTC "sbtc-token" amount))
      (try! (contract-call? SBTC transfer amount current-contract who none))))
    (print { type: "refund-rescue", who: who, sats: amount })
    (ok amount)
  )
)

;; ---- reads ----

(define-read-only (get-quota (who principal))
  { quota: (map-get? quotas who), paid: (default-to false (map-get? paid who)), refunded: (default-to false (map-get? refunded who)) }
)

(define-read-only (get-status)
  {
    deadline: DEADLINE,
    refund-after: REFUND_AFTER,
    open: (< burn-block-height DEADLINE),
    sats-paid: (var-get sats-paid),
    fakfun-bought: (var-get fakfun-bought),
    rescue-sats: (var-get rescue-sats),
    pool-sats: (get-pool-sats),
    pool-fakfun: (fakfun-for-sats (get-pool-sats)),
    released: (var-get released),
  }
)

;; ---- quotas: 27 sellers after the drain (block 9,642,398), 57464814856315253 FAKFUN units ----
(map load (list
  { who: 'SMAQBT70FCQQQZ56DJW0YKDY5SXPSN1KD8DJ8WPP, fakfun: u15561050703068300, sats: u4056030 }
  { who: 'SP1JAG6TV2XRYFGJN7CAAN6Z3CEW2YMZWMHJAJV91, fakfun: u12529409046762316, sats: u671150 }
  { who: 'SMH8FRN30ERW1SX26NJTJCKTDR3H27NRJ6W75WQE, fakfun: u7175194183755055, sats: u463144 }
  { who: 'SP1WX1MF8NY3AFNR2Y8XKDZW6HDC6KMKMPRC2W67B, fakfun: u3863820389000000, sats: u477483 }
  { who: 'SP3Q7W8W5FGFJGGWEKVW4PQ8MYTR3EMYQRJFN2RRC, fakfun: u3485075003027688, sats: u154895 } ;; 401284381 uSTX at 386
  { who: 'SP2T3S0F0XY7YSWS6YANK0YXGT7BE2D9EBT1MYM2F, fakfun: u2870489676131900, sats: u153485 }
  { who: 'SP30J9EZKY44SS1EBT8XNKJFA77Z4TSDBEP8ES0ND, fakfun: u2148976316072462, sats: u106770 }
  { who: 'SP3MZYWF2JWWYSP5NEH9Z8Y46D3HZVY3CZD5RGVHD, fakfun: u2000000000000000, sats: u279417 }
  { who: 'SP1BP036PHHJMZG6G2YYVKW4GH15KRD7YNKT6VW8Q, fakfun: u1690540168369787, sats: u173333 }
  { who: 'SP2YJGGD8YZ5F0XZAXERZ0DDNYSGG7SJHTGG9MWV8, fakfun: u1295356518469249, sats: u86647 } ;; 224475878 uSTX at 386
  { who: 'SP2Z2CBMGWB9MQZAF5Z8X56KS69XRV3SJF4WKJ7J9, fakfun: u1094731942233188, sats: u118702 }
  { who: 'SP14FSJX1Q9EV6RA2GP2WZ3RNK6DX7057QNXC4Z9B, fakfun: u998956600000000, sats: u93282 }
  { who: 'SP218F71JZ4R2ERQDKEBGA1FKVAQNZBM3HK7W8EA7, fakfun: u818267121589473, sats: u71050 }
  { who: 'SP3TS3T9GSGFEDW7ZBJNFXMH6RY0AP7HNCQEE77DH, fakfun: u713157583313905, sats: u80196 }
  { who: 'SP2CJR5N97PT7RT0TDS6YXHSV63GB4XFQD4MHYH4J, fakfun: u480442176850652, sats: u34730 } ;; 89975693 uSTX at 386
  { who: 'SP16PP6EYRCB7NCTGWAC73DH5X0KXWAPEQ8RKWAKS, fakfun: u208375500836183, sats: u15305 }
  { who: 'SP3X75QCH10WGBECRBZR61NSKXV0VGZKPM29HH4NX, fakfun: u180923007092788, sats: u13126 }
  { who: 'SPY3VW50YQCEWD905SSBPVF55D1E502ZV24TE2M6, fakfun: u77780898838013, sats: u8942 }
  { who: 'SP6SA6BTPNN5WDAWQ7GWJF1T5E2KWY01K9SZDBJQ, fakfun: u76878216392169, sats: u5619 }
  { who: 'SPAGW698C1DCJSEG40FB5973ESX2X88M80WHCDE1, fakfun: u65708710100222, sats: u4789 }
  { who: 'SPV9K21TBFAK4KNRJXF5DFP8N7W46G4V9RCJDC22, fakfun: u60066785808508, sats: u6881 }
  { who: 'SPW0CHYR5S4J0DM03ACH2PH9ZHPFJ776Z1EQBPSV, fakfun: u51730392603395, sats: u727 }
  { who: 'SP243WYF4G9ZJ91YJMPD4M6N8RRTJ5GJQ9RQMQA1C, fakfun: u4086957000000, sats: u295 }
  { who: 'SP1FYS3T21EA0038YX57FWCQGS58DAZ9B9Q6PAFPC, fakfun: u4086957000000, sats: u295 }
  { who: 'SP15WAVKQNT241YVCGQMJS777E17H9TS96M21Q5DX, fakfun: u4086957000000, sats: u295 }
  { who: 'SP7SX9AT5H41YGYRV8MACR1NESBYF6TRMC6P82DV, fakfun: u4086957000000, sats: u297 }
  { who: 'SP29D6YMDNAKN1P045T6Z817RTE1AC0JAA99WAX2B, fakfun: u1536088000000, sats: u111 }))
