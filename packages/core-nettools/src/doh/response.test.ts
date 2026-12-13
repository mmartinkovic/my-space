import { describe, expect, it } from 'vitest';
import cloudflare from './__fixtures__/cloudflare.json';
import google from './__fixtures__/google.json';
import { dohResponseSchema } from './response.ts';

const answerDataOf = (response: unknown) =>
  dohResponseSchema.parse(response).Answer?.map(({ type, data }) => [type, data]);

describe.each([
  ['cloudflare', cloudflare],
  ['google', google],
])('dohResponseSchema on recorded %s responses', (_resolver, recorded) => {
  it('reads the status, flags and answers of a NOERROR response', () => {
    const response = dohResponseSchema.parse(recorded.a);

    expect(response).toMatchObject({ Status: 0, TC: false, RD: true, RA: true, AD: true });
    expect(response.Question).toEqual([{ name: recorded.a.Question[0]?.name, type: 1 }]);
    expect(response.Answer).toEqual(recorded.a.Answer);
    expect(response.Answer).toHaveLength(2);
  });

  it('reads an answer that goes through a CNAME', () => {
    expect(answerDataOf(recorded.cname)).toEqual([
      [5, 'github.com.'],
      [1, '140.82.121.4'],
    ]);
  });

  it('reads MX, SOA, CAA and PTR data', () => {
    expect(answerDataOf(recorded.mx)).toEqual([[15, '0 mx.ietf.org.']]);
    expect(answerDataOf(recorded.soa)).toEqual([
      [6, 'elliott.ns.cloudflare.com. dns.cloudflare.com. 2422151317 10000 2400 604800 1800'],
    ]);
    expect(answerDataOf(recorded.caa)).toEqual([[257, '0 issue "pki.goog"']]);
    expect(answerDataOf(recorded.ptr)).toEqual([[12, 'dns.google.']]);
  });

  it.each([
    ['NXDOMAIN', recorded.nxdomain, 3],
    ['SERVFAIL', recorded.servfail, 2],
  ])('reads %s without answers and drops the unused fields', (_name, body, status) => {
    const response = dohResponseSchema.parse(body);

    expect(response.Status).toBe(status);
    expect(response.Answer).toBeUndefined();
    expect(response).not.toHaveProperty('Authority');
    expect(response).not.toHaveProperty('Comment');
  });
});

describe('dohResponseSchema', () => {
  it('keeps the data as each resolver writes it', () => {
    expect(answerDataOf(cloudflare.txt)).toContainEqual([16, '"v=spf1 -all"']);
    expect(answerDataOf(google.txt)).toContainEqual([16, 'v=spf1 -all']);
    expect(answerDataOf(cloudflare.srv)).toEqual([[33, '30 30 5222 scarlet.jabber.org']]);
    expect(answerDataOf(google.srv)).toEqual([[33, '30 30 5222 scarlet.jabber.org.']]);
  });

  it.each([
    ['an error body', { error: 'Invalid query name `bad..name`.' }],
    ['a status that is not a number', { ...cloudflare.a, Status: 'NOERROR' }],
    ['an answer without data', { ...cloudflare.a, Answer: [{ name: 'a', type: 1, TTL: 1 }] }],
    ['null', null],
  ])('rejects %s', (_name, body) => {
    expect(dohResponseSchema.safeParse(body).success).toBe(false);
  });
});
