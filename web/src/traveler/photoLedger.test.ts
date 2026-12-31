import { describe, expect, it } from 'vitest';
import { memoryStorage } from '../core/storage';
import { PhotoLedger } from './photoLedger';

describe('photo ledger (test 7)', () => {
  it('records saved then acknowledged, and survives a reload', () => {
    const storage = memoryStorage();
    const ledger = new PhotoLedger('s1', storage);
    ledger.markSaved('p1');
    ledger.markSaved('p2');
    ledger.markAcknowledged('p1');
    const reloaded = new PhotoLedger('s1', storage);
    expect(reloaded.status('p1')).toBe('acknowledged');
    expect(reloaded.status('p2')).toBe('saved');
    expect(reloaded.status('p3')).toBeNull();
    expect(reloaded.unacknowledged()).toEqual(['p2']);
    expect(reloaded.savedCount()).toBe(2);
  });

  it('keeps ids and status only, per session', () => {
    const storage = memoryStorage();
    new PhotoLedger('s1', storage).markSaved('p1');
    expect(storage.data.get('picplease.ledger.s1')).toBe('{"p1":"saved"}');
    expect(new PhotoLedger('s2', storage).savedCount()).toBe(0);
  });

  it('never goes back from acknowledged to saved', () => {
    const ledger = new PhotoLedger('s1', memoryStorage());
    ledger.markAcknowledged('p1');
    ledger.markSaved('p1');
    expect(ledger.status('p1')).toBe('acknowledged');
  });

  it('clear forgets everything; bad stored data reads as empty', () => {
    const storage = memoryStorage();
    const ledger = new PhotoLedger('s1', storage);
    ledger.markSaved('p1');
    ledger.clear();
    expect(storage.data.size).toBe(0);
    expect(ledger.savedCount()).toBe(0);
    storage.setItem('picplease.ledger.s1', '{"p1":"lost","p2":"saved"');
    expect(new PhotoLedger('s1', storage).savedCount()).toBe(0);
    storage.setItem('picplease.ledger.s1', '{"p1":"lost","p2":"saved"}');
    expect(new PhotoLedger('s1', storage).unacknowledged()).toEqual(['p2']);
  });

  it('a deleted photo is deleting until its ack, then deleted; never counted as saved', () => {
    const storage = memoryStorage();
    const ledger = new PhotoLedger('s1', storage);
    ledger.markSaved('p1');
    ledger.markDeleting('p2');
    expect(ledger.unacknowledged()).toEqual(['p1', 'p2']);
    expect(ledger.savedCount()).toBe(1);
    ledger.markAcknowledged('p2');
    ledger.markSaved('p2');
    const reloaded = new PhotoLedger('s1', storage);
    expect(reloaded.status('p2')).toBe('deleted');
    expect(reloaded.unacknowledged()).toEqual(['p1']);
    expect(reloaded.savedCount()).toBe(1);
    reloaded.markDeleting('p1');
    expect(reloaded.status('p1')).toBe('saved');
  });
});
