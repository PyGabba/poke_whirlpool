const a = require('assert');
const { requireKey } = require('../lib/auth');
const run = (expected, header) => {
  let status = 200;
  const res = { status(s) { status = s; return this; }, json() {} };
  requireKey(expected)({ get: () => header }, res, () => {});
  return status;
};
a.equal(run('k1', 'Bearer k1'), 200);
for (const h of [undefined, '', 'Bearer ', 'Bearer k2', 'k1', 'Bearer k11']) a.equal(run('k1', h), 401);
a.equal(run('', 'Bearer '), 401);
a.equal(run(undefined, 'Bearer undefined'), 401);
console.log('auth ok');
