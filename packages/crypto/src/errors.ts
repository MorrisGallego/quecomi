/** El texto cifrado no se pudo autenticar: clave equivocada, datos alterados o contexto distinto. */
export class DecryptError extends Error {
  constructor(message = 'No se pudieron descifrar los datos') {
    super(message);
    this.name = 'DecryptError';
  }
}

/** La contraseña no abre la clave de datos. */
export class WrongPasswordError extends Error {
  constructor() {
    super('Contraseña incorrecta');
    this.name = 'WrongPasswordError';
  }
}

/** La clave de recuperación está mal escrita o no corresponde a esta cuenta. */
export class InvalidRecoveryKeyError extends Error {
  constructor(message = 'La clave de recuperación no es válida') {
    super(message);
    this.name = 'InvalidRecoveryKeyError';
  }
}
