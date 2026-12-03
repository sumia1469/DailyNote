const crypto = require('node:crypto');
const ds = require('./datastore');
const { makeUserRecord } = require('./auth');
const { parseJsonBody, sendJson } = require('./utils');

const TTL = 30 * 60 * 1000;
const digest = value => crypto.createHash('sha256').update(value).digest('hex');
const eligible = user => user && user.active !== false && (!user.approval || user.approval === 'approved');
const accountState = user => Object.fromEntries(
  ['username', 'salt', 'active', 'approval', 'role', 'passwordResetAt', 'resetLinkDigest', 'resetLinkExpiresAt']
    .map(key => [key, user[key] ?? null])
);
const invalid = res => sendJson(res, 400, {message:'유효하지 않거나 만료된 링크예요. 관리자에게 새 링크를 요청해 주세요.'});
function noStore(res) {
  res.setHeader?.('Cache-Control','no-store');
  res.setHeader?.('Referrer-Policy','no-referrer');
}

async function issueResetLink(user) {
  if (!eligible(user)) return null;
  const token = user.id + '.' + crypto.randomBytes(32).toString('base64url');
  const expiresAt = Date.now() + TTL;
  const updated = await ds.updateUserIfCurrent(user.id, {
    resetLinkDigest: digest(token), resetLinkExpiresAt: expiresAt
  }, accountState(user));
  return updated ? {token, expiresAt:new Date(expiresAt).toISOString()} : null;
}

async function redeemResetLink(req, res) {
  noStore(res);
  const body = await parseJsonBody(req);
  const { token, password, passwordConfirmation } = body || {};
  if (typeof token !== 'string' || !/^[1-9][0-9]{0,15}\.[A-Za-z0-9_-]{43}$/.test(token)) return invalid(res);
  if (typeof password !== 'string' || password.length < 8 || password.length > 128)
    return sendJson(res,400,{message:'새 비밀번호는 8~128자로 입력하세요.'});
  if (password !== passwordConfirmation)
    return sendJson(res,400,{message:'비밀번호 확인이 일치하지 않습니다.'});

  const id = Number(token.split('.')[0]);
  if (!Number.isSafeInteger(id)) return invalid(res);
  const user = await ds.findOne('users', candidate => candidate.id === id);
  if (!eligible(user) || !Number.isSafeInteger(user.resetLinkExpiresAt)
      || user.resetLinkExpiresAt <= Date.now() || !/^[a-f0-9]{64}$/.test(user.resetLinkDigest || '')) return invalid(res);
  if (!crypto.timingSafeEqual(Buffer.from(digest(token),'hex'), Buffer.from(user.resetLinkDigest,'hex'))) return invalid(res);
  const updated = await ds.updateUserIfCurrent(id, {
    ...makeUserRecord(user.username,password),
    mustChangePassword:false,
    passwordResetAt:new Date(Math.max(Date.now(),(Date.parse(user.passwordResetAt)||0)+1)).toISOString(),
    resetLinkDigest:null,
    resetLinkExpiresAt:null
  }, accountState(user), user.resetLinkExpiresAt);
  if (!updated) return invalid(res);
  req.auditAuth={userId:updated.id,username:updated.username};
  return sendJson(res,200,{username:updated.username,message:'비밀번호를 재설정했습니다.'});
}

module.exports = { issueResetLink, redeemResetLink, noStore };
