export {
  type AuthKeys,
  changePassword,
  createAccount,
  type DataKeys,
  dataKeys,
  deriveAuthKey,
  deriveRecoveryAuthKey,
  importDek,
  type KeyBundle,
  type NewAccount,
  opaqueId,
  resetPasswordWithRecovery,
  unlockWithPassword,
} from './account';
export { fromBase64Url, toBase64Url } from './encoding';
export {
  type BlobVariant,
  ENVELOPE_VERSION,
  open,
  openBlob,
  openRecord,
  seal,
  sealBlob,
  sealRecord,
} from './envelope';
export { DecryptError, InvalidRecoveryKeyError, WrongPasswordError } from './errors';
export { DEFAULT_KDF, type KdfParams, validateKdf } from './kdf';
export { padme } from './padding';
export { parseRecoveryKey } from './recovery';
export { openWithPassword, type PasswordSealed, sealWithPassword } from './sealed';
