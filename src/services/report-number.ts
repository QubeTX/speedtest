/** Keep sub-resolution readings distinct from a measured zero in text exports. */
export function reportNumber(value: number, digits: number) {
  return value !== 0 && Math.abs(value) < 10 ** -digits
    ? String(Number(value.toPrecision(3)))
    : value.toFixed(digits);
}
