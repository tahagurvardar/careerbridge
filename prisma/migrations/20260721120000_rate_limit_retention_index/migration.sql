-- The auth rate limiter prunes (and the retention job deletes) rows by
-- "lastRequest". Without an index each prune scans the whole table, which an
-- attacker who can vary the client address could make large.
CREATE INDEX "rateLimit_lastRequest_idx" ON "rateLimit"("lastRequest");
