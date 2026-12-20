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

(define-constant ENTRY_BLOCKS u1440) ;; burn blocks, ~10 days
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
(define-constant HOLDERS u__HOLDERS_TOTAL__) ;; toHolders of the token (final snapshot)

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
  (+ (var-get sats-paid) (var-get rescue-sats))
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
    (and (> sats u0)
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

;; ---- quotas: __SELLERS__ sellers after the drain (block 9,642,398), __FAKFUN_TOTAL__ FAKFUN units ----
(map load (list
__QUOTAS__))
