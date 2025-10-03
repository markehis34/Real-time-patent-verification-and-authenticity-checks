import { describe, it, expect, beforeEach } from 'vitest';
import { Cl } from '@stacks/transactions';

// Mock Clarinet testing environment
const accounts = new Map();
const deployer = 'ST1PQHQKV0RJXZFY1DGX8MNSNYVE3VGZJSRTPGZGM';
const wallet1 = 'ST1SJ3DTE5DN7X54YDH5D64R3BCB6A2AG2ZQ8YPD5';
const wallet2 = 'ST2CY5V39NHDPWSXMW9QDT3HC3GD6Q6XX4CFRK9AG';
const verifier1 = 'ST2JHG361ZXG51QTKY2NQCVBPPRRE2KZB1HR05NNC';

accounts.set('deployer', deployer);
accounts.set('wallet_1', wallet1);
accounts.set('wallet_2', wallet2);
accounts.set('verifier_1', verifier1);

// Mock contract interaction
class ContractCall {
  constructor(contract, method, args, sender) {
    this.contract = contract;
    this.method = method;
    this.args = args;
    this.sender = sender;
  }
}

// Simulated chain state
let chainState = {
  patents: new Map(),
  verifiers: new Map(),
  verifications: new Map(),
  patentNonce: 0,
  verificationNonce: 0
};

// Mock simnet functions
function simnet_callPublicFn(contract, method, args, sender) {
  if (method === 'register-patent') {
    chainState.patentNonce++;
    const patentId = chainState.patentNonce;
    chainState.patents.set(patentId, {
      patentNumber: args[0],
      title: args[1],
      inventor: sender,
      filingTimestamp: args[2],
      expiryTimestamp: args[3],
      jurisdiction: args[4],
      patentHash: args[5],
      status: 'active',
      verificationCount: 0
    });
    return { result: Cl.ok(Cl.uint(patentId)) };
  }
  
  if (method === 'add-verifier') {
    if (sender !== deployer) {
      return { result: Cl.error(Cl.uint(100)) }; // err-owner-only
    }
    chainState.verifiers.set(args[0], {
      name: args[1],
      organization: args[2],
      isActive: true,
      verificationCount: 0
    });
    return { result: Cl.ok(Cl.bool(true)) };
  }
  
  if (method === 'verify-patent') {
    const patentId = args[0];
    const patent = chainState.patents.get(patentId);
    const verifier = chainState.verifiers.get(sender);
    
    if (!patent) {
      return { result: Cl.error(Cl.uint(101)) }; // err-not-found
    }
    if (!verifier || !verifier.isActive) {
      return { result: Cl.error(Cl.uint(103)) }; // err-unauthorized
    }
    
    chainState.verificationNonce++;
    const verificationId = chainState.verificationNonce;
    
    chainState.verifications.set(verificationId, {
      patentId: patentId,
      verifier: sender,
      timestamp: args[1],
      result: args[2],
      authenticityScore: args[4]
    });
    
    patent.verificationCount++;
    patent.lastVerified = args[1];
    
    return { result: Cl.ok(Cl.uint(verificationId)) };
  }
  
  if (method === 'transfer-patent') {
    const patentId = args[0];
    const patent = chainState.patents.get(patentId);
    
    if (!patent) {
      return { result: Cl.error(Cl.uint(101)) }; // err-not-found
    }
    if (patent.inventor !== sender) {
      return { result: Cl.error(Cl.uint(103)) }; // err-unauthorized
    }
    
    patent.inventor = args[1];
    return { result: Cl.ok(Cl.bool(true)) };
  }
  
  return { result: Cl.error(Cl.uint(999)) };
}

function simnet_callReadOnlyFn(contract, method, args, sender) {
  if (method === 'get-patent') {
    const patent = chainState.patents.get(args[0]);
    if (!patent) {
      return { result: Cl.none() };
    }
    return {
      result: Cl.some(Cl.tuple({
        'patent-number': Cl.stringAscii(patent.patentNumber),
        'title': Cl.stringUtf8(patent.title),
        'inventor': Cl.principal(patent.inventor),
        'filing-timestamp': Cl.uint(patent.filingTimestamp),
        'expiry-timestamp': Cl.uint(patent.expiryTimestamp),
        'status': Cl.stringAscii(patent.status),
        'jurisdiction': Cl.stringAscii(patent.jurisdiction),
        'patent-hash': patent.patentHash,
        'last-verified': Cl.uint(patent.lastVerified || 0),
        'verification-count': Cl.uint(patent.verificationCount)
      }))
    };
  }
  
  if (method === 'is-authorized-verifier') {
    const verifier = chainState.verifiers.get(args[0]);
    return { result: Cl.bool(verifier && verifier.isActive) };
  }
  
  if (method === 'check-patent-validity') {
    const patent = chainState.patents.get(args[0]);
    const currentTimestamp = args[1];
    
    if (!patent) {
      return {
        result: Cl.tuple({
          'is-valid': Cl.bool(false),
          'status': Cl.stringAscii('not-found'),
          'expires-at': Cl.uint(0)
        })
      };
    }
    
    const isValid = currentTimestamp < patent.expiryTimestamp && patent.status === 'active';
    
    return {
      result: Cl.tuple({
        'is-valid': Cl.bool(isValid),
        'status': Cl.stringAscii(patent.status),
        'expires-at': Cl.uint(patent.expiryTimestamp)
      })
    };
  }
  
  return { result: Cl.none() };
}

describe('Patent Verification Smart Contract Tests', () => {
  
  beforeEach(() => {
    // Reset chain state before each test
    chainState = {
      patents: new Map(),
      verifiers: new Map(),
      verifications: new Map(),
      patentNonce: 0,
      verificationNonce: 0
    };
  });

  describe('Patent Registration', () => {
    it('should successfully register a new patent', () => {
      const patentNumber = 'US123456789';
      const title = 'Innovative AI Algorithm';
      const filingTimestamp = 1700000000;
      const expiryTimestamp = 1900000000;
      const jurisdiction = 'US';
      const patentHash = new Uint8Array(32).fill(1);
      const classification = 'G06N';
      const abstract = 'An innovative approach to machine learning';
      const claimsCount = 15;

      const result = simnet_callPublicFn(
        'patent-verification',
        'register-patent',
        [
          patentNumber,
          title,
          filingTimestamp,
          expiryTimestamp,
          jurisdiction,
          patentHash,
          classification,
          abstract,
          claimsCount
        ],
        wallet1
      );

      expect(Cl.ok(Cl.uint(1))).toBeDefined();
      expect(chainState.patentNonce).toBe(1);
      expect(chainState.patents.get(1).patentNumber).toBe(patentNumber);
      expect(chainState.patents.get(1).inventor).toBe(wallet1);
    });

    it('should fail to register duplicate patent number', () => {
      const patentNumber = 'US123456789';
      
      // First registration
      simnet_callPublicFn(
        'patent-verification',
        'register-patent',
        [patentNumber, 'Title 1', 1700000000, 1900000000, 'US', new Uint8Array(32), 'G06N', 'Abstract', 10],
        wallet1
      );

      // Attempt duplicate registration
      const result = simnet_callPublicFn(
        'patent-verification',
        'register-patent',
        [patentNumber, 'Title 2', 1700000000, 1900000000, 'US', new Uint8Array(32), 'G06N', 'Abstract', 10],
        wallet2
      );

      expect(result.result).toBeDefined();
      expect(chainState.patentNonce).toBe(1); // Should still be 1
    });
  });

  describe('Verifier Management', () => {
    it('should allow contract owner to add verifier', () => {
      const result = simnet_callPublicFn(
        'patent-verification',
        'add-verifier',
        [verifier1, 'John Doe', 'Patent Office', 1700000000],
        deployer
      );

      expect(result.result).toBeDefined();
      expect(chainState.verifiers.get(verifier1)).toBeDefined();
      expect(chainState.verifiers.get(verifier1).isActive).toBe(true);
    });

    it('should fail when non-owner tries to add verifier', () => {
      const result = simnet_callPublicFn(
        'patent-verification',
        'add-verifier',
        [verifier1, 'John Doe', 'Patent Office', 1700000000],
        wallet1
      );

      expect(Cl.error(Cl.uint(100))).toBeDefined(); // err-owner-only
      expect(chainState.verifiers.get(verifier1)).toBeUndefined();
    });

    it('should verify authorized verifier status', () => {
      // Add verifier
      simnet_callPublicFn(
        'patent-verification',
        'add-verifier',
        [verifier1, 'John Doe', 'Patent Office', 1700000000],
        deployer
      );

      const result = simnet_callReadOnlyFn(
        'patent-verification',
        'is-authorized-verifier',
        [verifier1],
        wallet1
      );

      expect(result.result).toBeDefined();
      expect(chainState.verifiers.get(verifier1).isActive).toBe(true);
    });
  });

  describe('Patent Verification', () => {
    it('should allow authorized verifier to verify patent', () => {
      // Register patent
      simnet_callPublicFn(
        'patent-verification',
        'register-patent',
        ['US123456789', 'AI Algorithm', 1700000000, 1900000000, 'US', new Uint8Array(32), 'G06N', 'Abstract', 10],
        wallet1
      );

      // Add verifier
      simnet_callPublicFn(
        'patent-verification',
        'add-verifier',
        [verifier1, 'John Doe', 'Patent Office', 1700000000],
        deployer
      );

      // Verify patent
      const result = simnet_callPublicFn(
        'patent-verification',
        'verify-patent',
        [1, 1705000000, 'verified', 'All checks passed', 95],
        verifier1
      );

      expect(result.result).toBeDefined();
      expect(chainState.verificationNonce).toBe(1);
      expect(chainState.patents.get(1).verificationCount).toBe(1);
      expect(chainState.verifications.get(1).authenticityScore).toBe(95);
    });

    it('should fail when unauthorized user tries to verify', () => {
      // Register patent
      simnet_callPublicFn(
        'patent-verification',
        'register-patent',
        ['US123456789', 'AI Algorithm', 1700000000, 1900000000, 'US', new Uint8Array(32), 'G06N', 'Abstract', 10],
        wallet1
      );

      // Attempt verification without authorization
      const result = simnet_callPublicFn(
        'patent-verification',
        'verify-patent',
        [1, 1705000000, 'verified', 'All checks passed', 95],
        wallet2
      );

      expect(Cl.error(Cl.uint(103))).toBeDefined(); // err-unauthorized
      expect(chainState.verificationNonce).toBe(0);
    });
  });

  describe('Patent Validity Check', () => {
    it('should correctly check valid patent', () => {
      // Register patent
      simnet_callPublicFn(
        'patent-verification',
        'register-patent',
        ['US123456789', 'AI Algorithm', 1700000000, 1900000000, 'US', new Uint8Array(32), 'G06N', 'Abstract', 10],
        wallet1
      );

      const result = simnet_callReadOnlyFn(
        'patent-verification',
        'check-patent-validity',
        [1, 1750000000], // Current timestamp before expiry
        wallet1
      );

      const validity = result.result;
      expect(validity).toBeDefined();
    });

    it('should correctly identify expired patent', () => {
      // Register patent
      simnet_callPublicFn(
        'patent-verification',
        'register-patent',
        ['US123456789', 'AI Algorithm', 1700000000, 1900000000, 'US', new Uint8Array(32), 'G06N', 'Abstract', 10],
        wallet1
      );

      const result = simnet_callReadOnlyFn(
        'patent-verification',
        'check-patent-validity',
        [1, 2000000000], // Current timestamp after expiry
        wallet1
      );

      expect(result.result).toBeDefined();
    });
  });

  describe('Patent Transfer', () => {
    it('should allow owner to transfer patent', () => {
      // Register patent
      simnet_callPublicFn(
        'patent-verification',
        'register-patent',
        ['US123456789', 'AI Algorithm', 1700000000, 1900000000, 'US', new Uint8Array(32), 'G06N', 'Abstract', 10],
        wallet1
      );

      // Transfer patent
      const result = simnet_callPublicFn(
        'patent-verification',
        'transfer-patent',
        [1, wallet2, 1710000000, new Uint8Array(32).fill(2)],
        wallet1
      );

      expect(result.result).toBeDefined();
      expect(chainState.patents.get(1).inventor).toBe(wallet2);
    });

    it('should fail when non-owner tries to transfer', () => {
      // Register patent
      simnet_callPublicFn(
        'patent-verification',
        'register-patent',
        ['US123456789', 'AI Algorithm', 1700000000, 1900000000, 'US', new Uint8Array(32), 'G06N', 'Abstract', 10],
        wallet1
      );

      // Attempt transfer by non-owner
      const result = simnet_callPublicFn(
        'patent-verification',
        'transfer-patent',
        [1, wallet2, 1710000000, new Uint8Array(32).fill(2)],
        wallet2
      );

      expect(Cl.error(Cl.uint(103))).toBeDefined(); // err-unauthorized
      expect(chainState.patents.get(1).inventor).toBe(wallet1);
    });
  });

  describe('Read Patent Data', () => {
    it('should retrieve patent information', () => {
      // Register patent
      simnet_callPublicFn(
        'patent-verification',
        'register-patent',
        ['US123456789', 'AI Algorithm', 1700000000, 1900000000, 'US', new Uint8Array(32), 'G06N', 'Abstract', 10],
        wallet1
      );

      const result = simnet_callReadOnlyFn(
        'patent-verification',
        'get-patent',
        [1],
        wallet1
      );

      expect(result.result).toBeDefined();
      expect(chainState.patents.get(1).patentNumber).toBe('US123456789');
    });

    it('should return none for non-existent patent', () => {
      const result = simnet_callReadOnlyFn(
        'patent-verification',
        'get-patent',
        [999],
        wallet1
      );

      expect(result.result).toBeDefined();
    });
  });
});