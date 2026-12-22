/** Fixed pseudo-random numbers in [0, 1), so the banner's layout is the same on every render. */
export const rand = (i: number, n: number) => {
  const x = Math.sin((i + 1) * 12.9898 + n * 78.233) * 43758.5453;
  return x - Math.floor(x);
};
