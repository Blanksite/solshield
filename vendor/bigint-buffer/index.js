"use strict";

const { Buffer } = require("buffer");

// The same four functions as bigint-buffer, without its native code (GHSA-3gc7-fjrx-p6mg).
// Unlike the original, a number that doesn't fit is an error and never gets cut off.

function bytes(value) {
  if (!(value instanceof Uint8Array)) throw new TypeError("Expected a Buffer or Uint8Array");
  return value;
}

function read(list) {
  let hex = "";
  for (const byte of list) hex += byte.toString(16).padStart(2, "0");
  return hex ? BigInt("0x" + hex) : 0n;
}

exports.toBigIntBE = buf => read(bytes(buf));
exports.toBigIntLE = buf => read(Uint8Array.from(bytes(buf)).reverse());

exports.toBufferBE = (num, width) => {
  if (typeof num !== "bigint") throw new TypeError("Expected a BigInt");
  if (!Number.isInteger(width) || width < 0) throw new RangeError("Expected a whole number of bytes");
  if (num < 0n || num >> BigInt(width * 8) !== 0n) throw new RangeError("The number doesn't fit in " + width + " bytes");
  const out = Buffer.alloc(width);
  for (let i = width - 1, rest = num; i >= 0; i--, rest >>= 8n) out[i] = Number(rest & 255n);
  return out;
};
exports.toBufferLE = (num, width) => exports.toBufferBE(num, width).reverse();
