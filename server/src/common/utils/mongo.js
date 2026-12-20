// Small helpers shared by models and repositories. No business rules here.

const SECRET_FIELDS = ['passwordHash', 'encryptedRefreshToken'];

/** toJSON transform for every schema: strips secrets and __v, exposes `id`. */
export function secureToJSON(_doc, ret) {
  ret.id = String(ret._id);
  delete ret._id;
  delete ret.__v;
  for (const field of SECRET_FIELDS) delete ret[field];
  return ret;
}

/** Converts a lean Mongo document into a plain object with a string `id`. */
export function toPlain(doc) {
  if (!doc) return null;
  const { _id, __v, ...rest } = doc;
  return { id: String(_id), ...rest };
}

export function isDuplicateKeyError(err) {
  return Boolean(err) && err.code === 11000;
}
