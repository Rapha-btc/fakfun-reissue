;; NOT part of this relaunch (not in Clarinet.toml): the token deploy mints the FAKFUN left over to the deployer
;; (chavita.btc), who may seed a single-sided contract like this one later. Kept for reference; needs rework first
;; (it expected the token to open it).
;; fakfun-single-faktory: rock-single-faktory (contracts/reference) on faktory-pool-v3.
;; We supply the FAKFUN nobody bought back in the re-entry; anyone supplies sBTC.
;; Change from rock: on withdraw, 40% of the LP goes to the burn address (stays in the pool), not to the depositor.
;; FAKFUN reissue changes: deployed BEFORE the new token, which mints its FAKFUN here and calls initialize-pool from
;; its own deploy. So this contract never names the token in a contract-call (it does not exist yet at deploy):
;; every function that moves FAKFUN takes it as a trait and checks it is ROCK.
(define-constant POOL .fakfun-faktory-pool-v3)
(define-constant SBTC 'SM3VDXK3WZZSA84XXFKAFAF15NNZX32CTSG82JFQ4.sbtc-token)
(define-constant ROCK .fakfun-faktory-v2)

(use-trait ft-trait 'SP3FBR2AGK5H9QBDH3EEN6DF8EK8JY7RX8QJ5SVTE.sip-010-trait-ft-standard.sip-010-trait)
(define-constant BURN 'SP000000000000000000002Q6VF78)

(define-constant ERR_UNAUTHORIZED (err u403))
(define-constant ERR_NOT_INITIALIZED (err u404))
(define-constant ERR_ALREADY_INITIALIZED (err u405))
(define-constant ERR_INSUFFICIENT_AMOUNT (err u406))
(define-constant ERR_STILL_LOCKED (err u407))
(define-constant ERR_NO_DEPOSIT (err u408))
(define-constant ERR_TOO_LATE (err u409))
(define-constant ERR_CALC_AMOUNTS (err u410))
(define-constant ERR_WRONG_TOKEN (err u411))
(define-constant ERR_PRICE (err u412))


(define-constant MIN_LP_AMOUNT u20)

(define-constant LOCK_PERIOD u12960)
(define-constant ENTRY_PERIOD u3024)

(define-constant USER_BPS u60)

(define-data-var depositor (optional principal) none)
(define-data-var creation-block uint u0)
(define-data-var initial-token-amount uint u0)
(define-data-var token-used-for-lp uint u0)
(define-data-var total-lp-tokens uint u0)

(define-map user-lp-tokens
  principal
  uint
)

(define-public (initialize-pool (token-amount uint))
  ;; only the new token, from its deploy, right after minting `token-amount` FAKFUN here (nothing is pulled);
  ;; the depositor is that deploy's sender: it gets what nobody matched after ENTRY_PERIOD
  (begin
    (asserts! (is-eq contract-caller ROCK) ERR_UNAUTHORIZED)
    (asserts! (is-none (var-get depositor)) ERR_ALREADY_INITIALIZED)
    (asserts! (> token-amount u0) ERR_INSUFFICIENT_AMOUNT)

    (var-set depositor (some tx-sender))
    (var-set creation-block burn-block-height)
    (var-set initial-token-amount token-amount)

    (print {
      type: "pool-initialized",
      depositor: tx-sender,
      token-amount: token-amount,
      ft: ROCK,
      entry-ends: (+ burn-block-height ENTRY_PERIOD),
      unlock-block: (+ burn-block-height LOCK_PERIOD),
    })

    (ok true)
  )
)

;; max-sbtc: the most sats the caller accepts to pay, so a price moved just before the deposit cannot charge more
(define-public (deposit-sbtc-for-lp (token <ft-trait>) (lp-amount uint) (max-sbtc uint))
  (let (
      (token-ok (asserts! (is-eq (contract-of token) ROCK) ERR_WRONG_TOKEN))
      (amounts (unwrap! (calculate-amounts-for-lp lp-amount) ERR_CALC_AMOUNTS))
      (sbtc-needed (get sbtc-needed amounts))
      (token-needed (get token-needed amounts))
      (price-ok (asserts! (<= sbtc-needed max-sbtc) ERR_PRICE))
      ;; and the FAKFUN side never comes cheaper than the pool's opening price (a price pushed down cannot drain it)
      (floor-ok (asserts! (<= token-needed (+ (contract-call? .fakfun-reentry-faktory fakfun-for-sats sbtc-needed) u1)) ERR_PRICE)) ;; +1: the quote rounds up
      (deposit (try! (contract-call? SBTC transfer sbtc-needed tx-sender current-contract none)))
      (lp-result (try! (as-contract?
        (
          (with-ft SBTC "sbtc-token" sbtc-needed)
          (with-ft ROCK "FAKFUN" token-needed)
        )
        (try! (contract-call? POOL add-liquidity token lp-amount sbtc-needed token-needed))
      )))
      (lp-tokens-received (get lp lp-result))
      (current-lp (default-to u0 (map-get? user-lp-tokens tx-sender)))
    )
    (asserts! (is-some (var-get depositor)) ERR_NOT_INITIALIZED)
    (asserts! (< burn-block-height (+ (var-get creation-block) ENTRY_PERIOD))
      ERR_TOO_LATE
    )
    (asserts! (not (is-eq (some tx-sender) (var-get depositor))) ERR_UNAUTHORIZED)
    (asserts! (>= lp-amount MIN_LP_AMOUNT) ERR_INSUFFICIENT_AMOUNT)

    (map-set user-lp-tokens tx-sender (+ current-lp lp-tokens-received))
    (var-set total-lp-tokens (+ (var-get total-lp-tokens) lp-tokens-received))
    (var-set token-used-for-lp (+ (var-get token-used-for-lp) token-needed))

    (print {
      type: "community-lp-deposit",
      user: tx-sender,
      sbtc-in: sbtc-needed,
      token-used: token-needed,
      lp-tokens: lp-tokens-received,
      unlock-block: (+ (var-get creation-block) LOCK_PERIOD),
      ft: ROCK,
    })

    (ok lp-tokens-received)
  )
)

;; after the lock: 60% of the user's LP is removed and paid to them, 40% goes to the burn address,
;; so that liquidity stays in the pool for good (nothing goes back to Faktory)
(define-private (do-withdraw (token <ft-trait>) (user principal))
  (let (
      (unlock-block (+ (var-get creation-block) LOCK_PERIOD))
      (user-lp (default-to u0 (map-get? user-lp-tokens user)))
      (out-lp (/ (* user-lp USER_BPS) u100))
      (burn-lp (- user-lp out-lp))
    )
    (asserts! (is-eq (contract-of token) ROCK) ERR_WRONG_TOKEN)
    (asserts! (is-some (var-get depositor)) ERR_NOT_INITIALIZED)
    (asserts! (>= burn-block-height unlock-block) ERR_STILL_LOCKED)
    (asserts! (> user-lp u0) ERR_NO_DEPOSIT)

    (map-delete user-lp-tokens user)
    (var-set total-lp-tokens (- (var-get total-lp-tokens) user-lp))

    (let (
        (remove-result (try! (as-contract? ((with-ft POOL "lp-sbtc-token" user-lp))
          (try! (contract-call? POOL transfer burn-lp current-contract BURN none))
          (try! (contract-call? POOL remove-liquidity token out-lp u0 u0))
        )))
        (sbtc-received (get sbtc remove-result))
        (token-received (get token remove-result))
      )
      (try! (as-contract? ((with-ft SBTC "sbtc-token" sbtc-received) (with-ft ROCK "FAKFUN" token-received))
        (and (> sbtc-received u0)
          (try! (contract-call? SBTC transfer sbtc-received current-contract user none)))
        (and (> token-received u0)
          (try! (contract-call? token transfer token-received current-contract user none)))
      ))

      (print {
        type: "lp-withdrawal",
        user: user,
        withdrawn-by: tx-sender,
        lp-tokens: user-lp,
        lp-out: out-lp,
        lp-burnt: burn-lp,
        user-sbtc: sbtc-received,
        user-token: token-received,
        ft: ROCK,
      })

      (ok out-lp)
    )
  )
)

(define-public (withdraw-lp-tokens (token <ft-trait>))
  (do-withdraw token tx-sender)
)

(define-public (withdraw-lp-tokens-depositor (token <ft-trait>) (user principal))
  (begin
    (asserts! (is-eq (some tx-sender) (var-get depositor)) ERR_UNAUTHORIZED)
    (do-withdraw token user)
  )
)

(define-public (withdraw-remaining-token (token <ft-trait>))
  (let (
      (entry-end-block (+ (var-get creation-block) ENTRY_PERIOD))
      (depositor-principal (unwrap! (var-get depositor) ERR_NOT_INITIALIZED))
    )
    (asserts! (is-eq (contract-of token) ROCK) ERR_WRONG_TOKEN)
    (asserts! (>= burn-block-height entry-end-block) ERR_STILL_LOCKED)
    (asserts! (is-eq tx-sender depositor-principal) ERR_UNAUTHORIZED)

    (let ((remaining-token (- (var-get initial-token-amount) (var-get token-used-for-lp))))
      (and
        (> remaining-token u0)
        (try! (as-contract? ((with-ft ROCK "FAKFUN" remaining-token))
          (try! (contract-call? token transfer remaining-token current-contract
            depositor-principal none
          ))
        ))
      )

      (print {
        type: "token-withdrawal",
        amount: remaining-token,
        ft: ROCK,
      })

      (ok remaining-token)
    )
  )
)

(define-read-only (get-pool-info)
  {
    depositor: (var-get depositor),
    creation-block: (var-get creation-block),
    started: (> (var-get creation-block) u0),
    entry-ends: (+ (var-get creation-block) ENTRY_PERIOD),
    unlock-block: (+ (var-get creation-block) LOCK_PERIOD),
    is-unlocked: (and
      (> (var-get creation-block) u0)
      (>= burn-block-height (+ (var-get creation-block) LOCK_PERIOD))
    ),
    initial-token: (var-get initial-token-amount),
    token-used: (var-get token-used-for-lp),
    token-available: (- (var-get initial-token-amount) (var-get token-used-for-lp)),
    total-lp-tokens: (var-get total-lp-tokens),
    user-bps: USER_BPS,
  }
)

(define-read-only (get-user-lp-tokens (user principal))
  (default-to u0 (map-get? user-lp-tokens user))
)

(define-read-only (get-quote-for-lp (lp-amount uint))
  (contract-call? .fakfun-faktory-pool-v3 get-liquidity-quote-ceil lp-amount)
)

(define-read-only (calculate-amounts-for-lp (lp-amount uint))
  (let ((liquidity-quote (get-quote-for-lp lp-amount)))
    (asserts! (> lp-amount u0) ERR_INSUFFICIENT_AMOUNT)
    (ok {
      sbtc-needed: (get sbtc liquidity-quote),
      token-needed: (get token liquidity-quote),
    })
  )
)

(define-read-only (get-config)
  {
    ft: ROCK,
    pool: POOL,
    denomination: SBTC,
    depositor: (var-get depositor),
  }
)
