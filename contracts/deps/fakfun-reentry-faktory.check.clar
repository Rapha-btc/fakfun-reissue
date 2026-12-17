;; GENERATED for clarinet check only: the real contract is contracts/fakfun-reentry-faktory.clar
;; fakfun-reentry-faktory
;; Re-entry for FAKFUN after the sbtc-fakfun-amm-lp-v1 drain. Deployed BEFORE the new FAKFUN token.
;;
;; 1. For ENTRY_BLOCKS (~10 days), each seller after the drain (QUOTAS, generated from snapshot/reentry.json)
;;    may pay, once, exactly what they received when they sold: sats, or STX if they sold into the Bitflow STX pool.
;;    The white hats' recovered sats (net of their gas) are paid in with fund-rescue, also before the deadline.
;; 2. After the deadline, the owner swaps the STX into sBTC through the Jing router. Every sat now sits here,
;;    and the amount is final. This contract only ever holds sats (and STX until swapped), never FAKFUN.
;; 3. The new FAKFUN token is deployed (1,000M), and in that one deploy: it mints the snapshot holders and each
;;    seller who paid here (the FAKFUN they sold), calls release-to-pool (every sat goes straight to
;;    fakfun-faktory-pool-v3), mints the pool the FAKFUN that pairs with those sats at the pre-hack price
;;    (13,636,298 sats for 34,377,316,548,982,242 FAKFUN units, Charisma pool reserves at block 9,642,397; see
;;    fakfun-for-sats) and opens it (its LP goes to the burn address), then mints the rest to fakfun-single-faktory
;;    and opens it. Nobody holds the funds in between.
;; If nothing is released by REFUND_AFTER, everyone takes back what they paid, in sats (STX already swapped
;; is refunded as its share of the sats the swap returned, STX not swapped as STX).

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

(define-constant ERR_UNAUTHORIZED (err u401))
(define-constant ERR_NOT_ON_LIST (err u402))
(define-constant ERR_ALREADY_PAID (err u403))
(define-constant ERR_CLOSED (err u404))
(define-constant ERR_NOT_YET (err u405))
(define-constant ERR_RELEASED (err u406))
(define-constant ERR_STX_LEFT (err u407))
(define-constant ERR_NOTHING (err u409))
(define-constant ERR_REFUNDS_OPEN (err u410))


;; who may re-enter, for how much FAKFUN, at what price (exactly one of sats / ustx is non-zero)
(define-map quotas principal { fakfun: uint, sats: uint, ustx: uint })
(define-map paid principal bool)
(define-map refunded principal bool)
(define-map rescue-funds principal uint)

(define-data-var sats-paid uint u0)
(define-data-var stx-paid uint u0)
(define-data-var fakfun-bought uint u0)
(define-data-var rescue-sats uint u0)
(define-data-var swapped-sats uint u0) ;; sats the STX swaps returned
(define-data-var stx-swapped uint u0) ;; STX those swaps spent
(define-data-var released bool false)
;; refunds of STX payers: the last one takes whatever is left, so no rounding dust stays behind
(define-data-var stx-payers uint u0)
(define-data-var stx-refunds uint u0)
(define-data-var stx-refund-sats uint u0) ;; swap sats already refunded
(define-data-var stx-refund-ustx uint u0) ;; unswapped STX already refunded

(define-private (load (q { who: principal, fakfun: uint, sats: uint, ustx: uint }))
  (map-insert quotas (get who q) { fakfun: (get fakfun q), sats: (get sats q), ustx: (get ustx q) })
)

;; ---- 1. re-entry, before the deadline ----

(define-public (reenter)
  (let (
      (who tx-sender)
      (q (unwrap! (map-get? quotas who) ERR_NOT_ON_LIST))
    )
    (asserts! (< burn-block-height DEADLINE) ERR_CLOSED)
    (asserts! (map-insert paid who true) ERR_ALREADY_PAID)
    (if (> (get ustx q) u0)
      (begin
        (try! (stx-transfer? (get ustx q) who current-contract))
        (var-set stx-payers (+ (var-get stx-payers) u1))
        (var-set stx-paid (+ (var-get stx-paid) (get ustx q))))
      (begin
        (try! (contract-call? SBTC transfer (get sats q) who current-contract none))
        (var-set sats-paid (+ (var-get sats-paid) (get sats q)))))
    (var-set fakfun-bought (+ (var-get fakfun-bought) (get fakfun q)))
    (print { type: "reenter", who: who, fakfun: (get fakfun q), sats: (get sats q), ustx: (get ustx q) })
    (ok q)
  )
)

;; the white hats' recovered sats, net of gas: anyone may add them until the deadline; refundable like the rest
(define-public (fund-rescue (amount uint))
  (begin
    (asserts! (< burn-block-height DEADLINE) ERR_CLOSED)
    (asserts! (> amount u0) ERR_NOTHING)
    (try! (contract-call? SBTC transfer amount tx-sender current-contract none))
    (map-set rescue-funds tx-sender (+ (default-to u0 (map-get? rescue-funds tx-sender)) amount))
    (var-set rescue-sats (+ (var-get rescue-sats) amount))
    (print { type: "fund-rescue", who: tx-sender, amount: amount })
    (ok amount)
  )
)

;; ---- 2. after the deadline: STX -> sBTC through the Jing router ----

(define-public (swap-stx (amount uint) (limit-price uint) (update (optional (buff 8192))) (mid uint) (min-sbtc-out uint))
  (let ((stx-before (stx-get-balance current-contract)))
    (asserts! (is-eq tx-sender OWNER) ERR_UNAUTHORIZED)
    (asserts! (>= burn-block-height DEADLINE) ERR_NOT_YET)
    (asserts! (< burn-block-height REFUND_AFTER) ERR_REFUNDS_OPEN)
    (asserts! (not (var-get released)) ERR_RELEASED)
    (asserts! (<= amount (- (var-get stx-paid) (var-get stx-swapped))) ERR_NOTHING)
    (let ((res (try! (as-contract? ((with-stx amount))
            (try! (contract-call? .jing-router-stub smart-swap-stx-for-sbtc amount limit-price update mid min-sbtc-out)))))
          (spent (- stx-before (stx-get-balance current-contract))))
      (var-set swapped-sats (+ (var-get swapped-sats) (get out res)))
      (var-set stx-swapped (+ (var-get stx-swapped) spent))
      (print { type: "swap-stx", stx-in: spent, sats-out: (get out res) })
      (ok { stx-in: spent, sats-out: (get out res) })
    )
  )
)

;; ---- 3/4. after the token is deployed: hand the pool's two sides to the owner ----

(define-read-only (get-pool-sats)
  (+ u100000 (var-get sats-paid) (var-get rescue-sats) (var-get swapped-sats))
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
    (asserts! (is-eq (var-get stx-swapped) (var-get stx-paid)) ERR_STX_LEFT)
    (var-set released true)
    (and false
      (try! (as-contract? ((with-ft SBTC "sbtc-token" sats))
        (try! (contract-call? SBTC transfer sats current-contract POOL none)))))
    (print { type: "release-to-pool", sats: sats, pool-fakfun: (fakfun-for-sats sats), to: POOL,
             sats-paid: (var-get sats-paid), rescue-sats: (var-get rescue-sats), swapped-sats: (var-get swapped-sats) })
    (ok sats)
  )
)

;; ---- refunds, only if nothing was released by REFUND_AFTER ----

(define-public (refund)
  (let (
      (who tx-sender)
      (q (unwrap! (map-get? quotas who) ERR_NOT_ON_LIST))
      (stx-total (var-get stx-paid))
      (is-stx (> (get ustx q) u0))
      (last-stx (and is-stx (is-eq (+ (var-get stx-refunds) u1) (var-get stx-payers))))
      ;; sats payers get exactly what they paid; STX payers their share of the swap sats and of the STX not
      ;; swapped, and the last STX payer everything left of both (no rounding dust stays behind)
      (sats-out (if is-stx
        (if last-stx
          (- (var-get swapped-sats) (var-get stx-refund-sats))
          (/ (* (get ustx q) (var-get swapped-sats)) stx-total))
        (get sats q)))
      (stx-out (if is-stx
        (if last-stx
          (- (- stx-total (var-get stx-swapped)) (var-get stx-refund-ustx))
          (/ (* (get ustx q) (- stx-total (var-get stx-swapped))) stx-total))
        u0))
    )
    (asserts! (>= burn-block-height REFUND_AFTER) ERR_NOT_YET)
    (asserts! (not (var-get released)) ERR_RELEASED)
    (asserts! (default-to false (map-get? paid who)) ERR_NOTHING)
    (asserts! (map-insert refunded who true) ERR_ALREADY_PAID)
    (and is-stx (begin
      (var-set stx-refunds (+ (var-get stx-refunds) u1))
      (var-set stx-refund-sats (+ (var-get stx-refund-sats) sats-out))
      (var-set stx-refund-ustx (+ (var-get stx-refund-ustx) stx-out))))
    (try! (as-contract? ((with-ft SBTC "sbtc-token" sats-out) (with-stx stx-out))
      (and (> sats-out u0) (try! (contract-call? SBTC transfer sats-out current-contract who none)))
      (and (> stx-out u0) (try! (stx-transfer? stx-out current-contract who)))))
    (print { type: "refund", who: who, sats: sats-out, ustx: stx-out, last-stx: last-stx })
    (ok { sats: sats-out, ustx: stx-out })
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
    stx-paid: (var-get stx-paid),
    fakfun-bought: (var-get fakfun-bought),
    rescue-sats: (var-get rescue-sats),
    swapped-sats: (var-get swapped-sats),
    stx-swapped: (var-get stx-swapped),
    pool-sats: (get-pool-sats),
    pool-fakfun: (fakfun-for-sats (get-pool-sats)),
    released: (var-get released),
  }
)

;; ---- quotas: 27 sellers after the drain (block 9,642,398), 57464814856315253 FAKFUN units ----
(map load (list
  { who: 'SMAQBT70FCQQQZ56DJW0YKDY5SXPSN1KD8DJ8WPP, fakfun: u15561050703068300, sats: u4056030, ustx: u0 }
  { who: 'SP1JAG6TV2XRYFGJN7CAAN6Z3CEW2YMZWMHJAJV91, fakfun: u12529409046762316, sats: u671150, ustx: u0 }
  { who: 'SMH8FRN30ERW1SX26NJTJCKTDR3H27NRJ6W75WQE, fakfun: u7175194183755055, sats: u463144, ustx: u0 }
  { who: 'SP1WX1MF8NY3AFNR2Y8XKDZW6HDC6KMKMPRC2W67B, fakfun: u3863820389000000, sats: u477483, ustx: u0 }
  { who: 'SP3Q7W8W5FGFJGGWEKVW4PQ8MYTR3EMYQRJFN2RRC, fakfun: u3485075003027688, sats: u0, ustx: u401284381 }
  { who: 'SP2T3S0F0XY7YSWS6YANK0YXGT7BE2D9EBT1MYM2F, fakfun: u2870489676131900, sats: u153485, ustx: u0 }
  { who: 'SP30J9EZKY44SS1EBT8XNKJFA77Z4TSDBEP8ES0ND, fakfun: u2148976316072462, sats: u106770, ustx: u0 }
  { who: 'SP3MZYWF2JWWYSP5NEH9Z8Y46D3HZVY3CZD5RGVHD, fakfun: u2000000000000000, sats: u279417, ustx: u0 }
  { who: 'SP1BP036PHHJMZG6G2YYVKW4GH15KRD7YNKT6VW8Q, fakfun: u1690540168369787, sats: u173333, ustx: u0 }
  { who: 'SP2YJGGD8YZ5F0XZAXERZ0DDNYSGG7SJHTGG9MWV8, fakfun: u1295356518469249, sats: u0, ustx: u224475878 }
  { who: 'SP2Z2CBMGWB9MQZAF5Z8X56KS69XRV3SJF4WKJ7J9, fakfun: u1094731942233188, sats: u118702, ustx: u0 }
  { who: 'SP14FSJX1Q9EV6RA2GP2WZ3RNK6DX7057QNXC4Z9B, fakfun: u998956600000000, sats: u93282, ustx: u0 }
  { who: 'SP218F71JZ4R2ERQDKEBGA1FKVAQNZBM3HK7W8EA7, fakfun: u818267121589473, sats: u71050, ustx: u0 }
  { who: 'SP3TS3T9GSGFEDW7ZBJNFXMH6RY0AP7HNCQEE77DH, fakfun: u713157583313905, sats: u80196, ustx: u0 }
  { who: 'SP2CJR5N97PT7RT0TDS6YXHSV63GB4XFQD4MHYH4J, fakfun: u480442176850652, sats: u0, ustx: u89975693 }
  { who: 'SP16PP6EYRCB7NCTGWAC73DH5X0KXWAPEQ8RKWAKS, fakfun: u208375500836183, sats: u15305, ustx: u0 }
  { who: 'SP3X75QCH10WGBECRBZR61NSKXV0VGZKPM29HH4NX, fakfun: u180923007092788, sats: u13126, ustx: u0 }
  { who: 'SPY3VW50YQCEWD905SSBPVF55D1E502ZV24TE2M6, fakfun: u77780898838013, sats: u8942, ustx: u0 }
  { who: 'SP6SA6BTPNN5WDAWQ7GWJF1T5E2KWY01K9SZDBJQ, fakfun: u76878216392169, sats: u5619, ustx: u0 }
  { who: 'SPAGW698C1DCJSEG40FB5973ESX2X88M80WHCDE1, fakfun: u65708710100222, sats: u4789, ustx: u0 }
  { who: 'SPV9K21TBFAK4KNRJXF5DFP8N7W46G4V9RCJDC22, fakfun: u60066785808508, sats: u6881, ustx: u0 }
  { who: 'SPW0CHYR5S4J0DM03ACH2PH9ZHPFJ776Z1EQBPSV, fakfun: u51730392603395, sats: u727, ustx: u0 }
  { who: 'SP243WYF4G9ZJ91YJMPD4M6N8RRTJ5GJQ9RQMQA1C, fakfun: u4086957000000, sats: u295, ustx: u0 }
  { who: 'SP1FYS3T21EA0038YX57FWCQGS58DAZ9B9Q6PAFPC, fakfun: u4086957000000, sats: u295, ustx: u0 }
  { who: 'SP15WAVKQNT241YVCGQMJS777E17H9TS96M21Q5DX, fakfun: u4086957000000, sats: u295, ustx: u0 }
  { who: 'SP7SX9AT5H41YGYRV8MACR1NESBYF6TRMC6P82DV, fakfun: u4086957000000, sats: u297, ustx: u0 }
  { who: 'SP29D6YMDNAKN1P045T6Z817RTE1AC0JAA99WAX2B, fakfun: u1536088000000, sats: u111, ustx: u0 }))
