/** Region times are compared and saved at this precision. */
export const roundToFiveDecimals = (n: number) =>
  Math.round(n * 100000) / 100000;
