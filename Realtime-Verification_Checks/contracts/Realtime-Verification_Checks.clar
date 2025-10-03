;; Patent Verification and Authenticity Smart Contract
;; Real-time patent verification system with timestamp-based tracking

;; Constants
(define-constant contract-owner tx-sender)
(define-constant err-owner-only (err u100))
(define-constant err-not-found (err u101))
(define-constant err-already-exists (err u102))
(define-constant err-unauthorized (err u103))
(define-constant err-invalid-status (err u104))
(define-constant err-expired (err u105))
(define-constant err-invalid-verifier (err u106))

;; Data Variables
(define-data-var patent-nonce uint u0)
(define-data-var verification-nonce uint u0)
(define-data-var verifier-count uint u0)

;; Data Maps

;; Patent Registry
(define-map patents
  { patent-id: uint }
  {
    patent-number: (string-ascii 50),
    title: (string-utf8 256),
    inventor: principal,
    filing-timestamp: uint,
    expiry-timestamp: uint,
    status: (string-ascii 20),
    jurisdiction: (string-ascii 50),
    patent-hash: (buff 32),
    last-verified: uint,
    verification-count: uint
  }
)

;; Patent Number to ID mapping
(define-map patent-number-to-id
  { patent-number: (string-ascii 50) }
  { patent-id: uint }
)

;; Authorized Verifiers
(define-map authorized-verifiers
  { verifier: principal }
  {
    name: (string-utf8 100),
    organization: (string-utf8 100),
    authorized-at: uint,
    verification-count: uint,
    is-active: bool
  }
)

;; Verification Records
(define-map verification-records
  { verification-id: uint }
  {
    patent-id: uint,
    verifier: principal,
    verification-timestamp: uint,
    verification-result: (string-ascii 20),
    notes: (string-utf8 500),
    authenticity-score: uint
  }
)

;; Patent Verification History (linking verifications to patents)
(define-map patent-verifications
  { patent-id: uint, verification-index: uint }
  { verification-id: uint }
)

;; Ownership Transfer Records
(define-map ownership-history
  { patent-id: uint, transfer-index: uint }
  {
    from-owner: principal,
    to-owner: principal,
    transfer-timestamp: uint,
    transfer-hash: (buff 32)
  }
)

;; Patent Metadata (additional information)
(define-map patent-metadata
  { patent-id: uint }
  {
    classification: (string-ascii 50),
    abstract: (string-utf8 1000),
    claims-count: uint,
    related-patents: (list 10 uint)
  }
)

;; Read-only functions

(define-read-only (get-patent (patent-id uint))
  (map-get? patents { patent-id: patent-id })
)

(define-read-only (get-patent-by-number (patent-number (string-ascii 50)))
  (match (map-get? patent-number-to-id { patent-number: patent-number })
    entry (get-patent (get patent-id entry))
    none
  )
)

(define-read-only (get-verification-record (verification-id uint))
  (map-get? verification-records { verification-id: verification-id })
)

(define-read-only (get-verifier-info (verifier principal))
  (map-get? authorized-verifiers { verifier: verifier })
)

(define-read-only (is-authorized-verifier (verifier principal))
  (match (map-get? authorized-verifiers { verifier: verifier })
    entry (get is-active entry)
    false
  )
)

(define-read-only (get-patent-verification (patent-id uint) (verification-index uint))
  (match (map-get? patent-verifications { patent-id: patent-id, verification-index: verification-index })
    entry (get-verification-record (get verification-id entry))
    none
  )
)

(define-read-only (get-ownership-history (patent-id uint) (transfer-index uint))
  (map-get? ownership-history { patent-id: patent-id, transfer-index: transfer-index })
)

(define-read-only (get-patent-metadata (patent-id uint))
  (map-get? patent-metadata { patent-id: patent-id })
)

(define-read-only (get-current-patent-nonce)
  (var-get patent-nonce)
)

(define-read-only (get-current-verification-nonce)
  (var-get verification-nonce)
)

(define-read-only (check-patent-validity (patent-id uint) (current-timestamp uint))
  (match (get-patent patent-id)
    patent-data
      (let
        (
          (expiry (get expiry-timestamp patent-data))
          (status (get status patent-data))
        )
        {
          is-valid: (and 
            (< current-timestamp expiry)
            (is-eq status "active")
          ),
          status: status,
          expires-at: expiry
        }
      )
    { is-valid: false, status: "not-found", expires-at: u0 }
  )
)

;; Public functions

;; Register a new patent
(define-public (register-patent 
  (patent-number (string-ascii 50))
  (title (string-utf8 256))
  (filing-timestamp uint)
  (expiry-timestamp uint)
  (jurisdiction (string-ascii 50))
  (patent-hash (buff 32))
  (classification (string-ascii 50))
  (abstract (string-utf8 1000))
  (claims-count uint)
)
  (let
    (
      (new-patent-id (+ (var-get patent-nonce) u1))
    )
    ;; Check if patent number already exists
    (asserts! (is-none (map-get? patent-number-to-id { patent-number: patent-number })) err-already-exists)
    
    ;; Register patent
    (map-set patents
      { patent-id: new-patent-id }
      {
        patent-number: patent-number,
        title: title,
        inventor: tx-sender,
        filing-timestamp: filing-timestamp,
        expiry-timestamp: expiry-timestamp,
        status: "active",
        jurisdiction: jurisdiction,
        patent-hash: patent-hash,
        last-verified: u0,
        verification-count: u0
      }
    )
    
    ;; Map patent number to ID
    (map-set patent-number-to-id
      { patent-number: patent-number }
      { patent-id: new-patent-id }
    )
    
    ;; Store metadata
    (map-set patent-metadata
      { patent-id: new-patent-id }
      {
        classification: classification,
        abstract: abstract,
        claims-count: claims-count,
        related-patents: (list)
      }
    )
    
    ;; Increment nonce
    (var-set patent-nonce new-patent-id)
    
    (ok new-patent-id)
  )
)

;; Add authorized verifier (only contract owner)
(define-public (add-verifier 
  (verifier principal)
  (name (string-utf8 100))
  (organization (string-utf8 100))
  (authorized-at uint)
)
  (begin
    (asserts! (is-eq tx-sender contract-owner) err-owner-only)
    (asserts! (is-none (map-get? authorized-verifiers { verifier: verifier })) err-already-exists)
    
    (map-set authorized-verifiers
      { verifier: verifier }
      {
        name: name,
        organization: organization,
        authorized-at: authorized-at,
        verification-count: u0,
        is-active: true
      }
    )
    
    (var-set verifier-count (+ (var-get verifier-count) u1))
    (ok true)
  )
)

;; Deactivate verifier
(define-public (deactivate-verifier (verifier principal))
  (let
    (
      (verifier-data (unwrap! (map-get? authorized-verifiers { verifier: verifier }) err-not-found))
    )
    (asserts! (is-eq tx-sender contract-owner) err-owner-only)
    
    (map-set authorized-verifiers
      { verifier: verifier }
      (merge verifier-data { is-active: false })
    )
    
    (ok true)
  )
)

;; Perform patent verification
(define-public (verify-patent
  (patent-id uint)
  (verification-timestamp uint)
  (verification-result (string-ascii 20))
  (notes (string-utf8 500))
  (authenticity-score uint)
)
  (let
    (
      (patent-data (unwrap! (get-patent patent-id) err-not-found))
      (verifier-data (unwrap! (map-get? authorized-verifiers { verifier: tx-sender }) err-unauthorized))
      (new-verification-id (+ (var-get verification-nonce) u1))
      (current-verification-count (get verification-count patent-data))
    )
    ;; Check if verifier is authorized and active
    (asserts! (get is-active verifier-data) err-unauthorized)
    
    ;; Create verification record
    (map-set verification-records
      { verification-id: new-verification-id }
      {
        patent-id: patent-id,
        verifier: tx-sender,
        verification-timestamp: verification-timestamp,
        verification-result: verification-result,
        notes: notes,
        authenticity-score: authenticity-score
      }
    )
    
    ;; Link verification to patent
    (map-set patent-verifications
      { patent-id: patent-id, verification-index: current-verification-count }
      { verification-id: new-verification-id }
    )
    
    ;; Update patent verification info
    (map-set patents
      { patent-id: patent-id }
      (merge patent-data {
        last-verified: verification-timestamp,
        verification-count: (+ current-verification-count u1)
      })
    )
    
    ;; Update verifier stats
    (map-set authorized-verifiers
      { verifier: tx-sender }
      (merge verifier-data {
        verification-count: (+ (get verification-count verifier-data) u1)
      })
    )
    
    ;; Increment verification nonce
    (var-set verification-nonce new-verification-id)
    
    (ok new-verification-id)
  )
)

;; Transfer patent ownership
(define-public (transfer-patent
  (patent-id uint)
  (new-owner principal)
  (transfer-timestamp uint)
  (transfer-hash (buff 32))
)
  (let
    (
      (patent-data (unwrap! (get-patent patent-id) err-not-found))
      (current-owner (get inventor patent-data))
    )
    ;; Only current owner can transfer
    (asserts! (is-eq tx-sender current-owner) err-unauthorized)
    
    ;; Record transfer in history
    (map-set ownership-history
      { patent-id: patent-id, transfer-index: u0 }
      {
        from-owner: current-owner,
        to-owner: new-owner,
        transfer-timestamp: transfer-timestamp,
        transfer-hash: transfer-hash
      }
    )
    
    ;; Update patent ownership
    (map-set patents
      { patent-id: patent-id }
      (merge patent-data { inventor: new-owner })
    )
    
    (ok true)
  )
)

;; Update patent status
(define-public (update-patent-status
  (patent-id uint)
  (new-status (string-ascii 20))
)
  (let
    (
      (patent-data (unwrap! (get-patent patent-id) err-not-found))
    )
    ;; Only patent owner or contract owner can update status
    (asserts! 
      (or 
        (is-eq tx-sender (get inventor patent-data))
        (is-eq tx-sender contract-owner)
      )
      err-unauthorized
    )
    
    (map-set patents
      { patent-id: patent-id }
      (merge patent-data { status: new-status })
    )
    
    (ok true)
  )
)

;; Add related patents
(define-public (add-related-patents
  (patent-id uint)
  (related-patents (list 10 uint))
)
  (let
    (
      (patent-data (unwrap! (get-patent patent-id) err-not-found))
      (metadata (unwrap! (get-patent-metadata patent-id) err-not-found))
    )
    ;; Only patent owner can add related patents
    (asserts! (is-eq tx-sender (get inventor patent-data)) err-unauthorized)
    
    (map-set patent-metadata
      { patent-id: patent-id }
      (merge metadata { related-patents: related-patents })
    )
    
    (ok true)
  )
)

;; Batch verification check (for quick authenticity verification)
(define-read-only (batch-check-authenticity (patent-ids (list 20 uint)) (current-timestamp uint))
  (map check-single-authenticity patent-ids)
)

(define-private (check-single-authenticity (patent-id uint))
  (match (get-patent patent-id)
    patent-data
      {
        patent-id: patent-id,
        is-authentic: (> (get verification-count patent-data) u0),
        last-verified: (get last-verified patent-data),
        verification-count: (get verification-count patent-data),
        status: (get status patent-data)
      }
    {
      patent-id: patent-id,
      is-authentic: false,
      last-verified: u0,
      verification-count: u0,
      status: "not-found"
    }
  )
)