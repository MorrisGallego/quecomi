import { WrongPasswordError } from '@diet/crypto';
import { decryptBackupJson, encryptBackupJson, parseEncryptedBackup } from './backupCrypto';

const opts = { kdf: { alg: 'argon2id' as const, m: 1024, t: 1, p: 1 }, allowWeakKdf: true };

describe('copia cifrada', () => {
  it('ida y vuelta y detección de formato', async () => {
    const json = JSON.stringify({ format: 'diet-tracker-backup', hola: 'ñandú' });
    const text = await encryptBackupJson(json, 'contraseña', opts);
    expect(text).not.toContain('ñandú');
    const file = parseEncryptedBackup(text);
    expect(file).not.toBeNull();
    expect(await decryptBackupJson(file!, 'contraseña', opts)).toBe(json);
    await expect(decryptBackupJson(file!, 'otra cosa', opts)).rejects.toBeInstanceOf(
      WrongPasswordError,
    );
  });

  it('una copia normal o un texto cualquiera no son copias cifradas', () => {
    expect(parseEncryptedBackup('{"format":"diet-tracker-backup"}')).toBeNull();
    expect(parseEncryptedBackup('no json')).toBeNull();
    expect(parseEncryptedBackup('null')).toBeNull();
  });

  it('rechaza contraseñas cortas y archivos dañados o de versiones futuras', async () => {
    await expect(encryptBackupJson('{}', 'corta', opts)).rejects.toThrow('al menos 8');
    expect(() =>
      parseEncryptedBackup('{"format":"diet-tracker-backup-encrypted","version":2}'),
    ).toThrow('más nueva');
    expect(() =>
      parseEncryptedBackup('{"format":"diet-tracker-backup-encrypted","version":1}'),
    ).toThrow('dañada');
    expect(() =>
      parseEncryptedBackup(
        '{"format":"diet-tracker-backup-encrypted","version":1,"salt":"a","data":"b","kdf":{"alg":"argon2id","m":99999999,"t":1,"p":1}}',
      ),
    ).toThrow('dañada');
  });
});
