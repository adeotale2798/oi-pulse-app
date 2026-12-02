import assert from "node:assert/strict";
import {
  isKiteCredentialProblem,
  kiteCredentialTitle,
} from "./kiteCredentialHealth.js";

assert.equal(
  isKiteCredentialProblem({ has_kite_credentials: false }),
  true,
  "missing credentials",
);

assert.equal(
  isKiteCredentialProblem({
    has_kite_credentials: true,
    kite_token_issue: true,
    last_error: null,
  }),
  true,
  "explicit token issue",
);

assert.equal(
  isKiteCredentialProblem({
    has_kite_credentials: true,
    kite_token_issue: false,
    last_error: null,
  }),
  false,
  "healthy live session",
);

assert.equal(
  isKiteCredentialProblem({
    has_kite_credentials: true,
    kite_token_issue: false,
    last_error: "TokenException: Incorrect 'api_key' or 'access_token'.",
  }),
  true,
  "TokenException mismatch",
);

assert.equal(
  isKiteCredentialProblem({
    has_kite_credentials: true,
    kite_token_issue: false,
    last_error:
      "API key updated — complete Kite login (request_token) or paste a fresh access_token to go live.",
  }),
  false,
  "soft rotate guidance must not look like TokenException",
);

assert.equal(
  isKiteCredentialProblem({
    publisher_feed_configured: true,
    publisher_feed_live: true,
    publisher_feed_attention: false,
  }),
  false,
  "healthy sanitized publisher status",
);

assert.equal(
  isKiteCredentialProblem({
    publisher_feed_configured: false,
    publisher_feed_attention: false,
  }),
  true,
  "missing credentials in sanitized publisher status",
);

assert.equal(
  isKiteCredentialProblem({
    publisher_feed_configured: true,
    publisher_feed_attention: true,
  }),
  true,
  "sanitized publisher token issue",
);

assert.equal(
  kiteCredentialTitle({
    publisher_feed_configured: true,
    publisher_feed_attention: true,
  }),
  "Market feed session issue",
  "sanitized token issue should not be labeled as missing credentials",
);

console.log("kiteCredentialHealth.test.js: ok");
