;; clarinet check only: same signature as SPV9K21TBFAK4KNRJXF5DFP8N7W46G4V9RCJDC22.swap-router-sbtc-stx-jing-v6-1
;; smart-swap-stx-for-sbtc. Clarinet cannot load the real router (its 72 mainnet dependencies span epochs 2.05-4.0),
;; so the check copy of fakfun-reentry-faktory calls this; the real contract calls the real router (test on stxer).
(define-public (smart-swap-stx-for-sbtc (amount uint) (limit-price uint) (update (optional (buff 8192))) (mid uint) (min-sbtc-out uint))
  (begin
    (try! (stx-transfer? amount tx-sender current-contract))
    (ok { dlmm-in: u0, dlmm-out: u0, jing-in: u0, jing-ok: false, jing-out: u0, out: min-sbtc-out, unsold: u0,
          velar-in: u0, velar-out: u0, xyk-in: u0, xyk-out: u0, zest-in: u0, zest-out: u0 })))
