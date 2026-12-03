// The first bead picture: small, so it is finished in the first week or two (pretend month).
// 7 x 7 cells, drawn by hand in the colours of PICTURE_PALETTE (base-36 indexes, row by row from
// the top left), like the generated pictures in pictures.js. Later pictures are the 16 x 16 ones.
// Pre-wife audit (m4.7): a plain pink heart with one light highlight (no white square, no dark
// corners), and the next few "surprise" pictures stay small too (SMALL_PICTURES, 8 x 8).
export const FIRST_PICTURE = {
  key: 'little-heart', name: 'Little heart', size: 7,
  cells: '6666666'
    + '6886886'
    + '8878888'
    + '8788888'
    + '6888886'
    + '6688866'
    + '6668666',
};

/** The pictures after the heart when none is chosen ("Surprise me"): 64 squares each, before any big one. */
export const SMALL_PICTURES = [
  { key: 'little-sun', name: 'Little sun', size: 8,
    cells: 'diiddiid'
      + 'iideedii'
      + 'ideeeedi'
      + 'deeeeeed'
      + 'deeeeeed'
      + 'ideeeedi'
      + 'iideedii'
      + 'diiddiid' },
  { key: 'little-sprout', name: 'Little sprout', size: 8,
    cells: '11111111'
      + '1ff11gg1'
      + '1fffggg1'
      + '111fg111'
      + '1111f111'
      + '1bbbbbb1'
      + '11baab11'
      + '11baab11' },
  { key: 'little-mushroom', name: 'Little mushroom', size: 8,
    cells: '66666666'
      + '66aaaa66'
      + '6a0aa0a6'
      + 'aaaaaaaa'
      + '66111166'
      + '66111166'
      + '66111166'
      + 'ffffffff' },
  { key: 'little-moon', name: 'Little moon', size: 8,
    cells: 'nnnddnnn'
      + 'nnddnnn1'
      + 'nddnnnnn'
      + 'nddnn1nn'
      + 'nddnnnnn'
      + 'nddnnnnn'
      + 'nnddnnnn'
      + 'nnnddnn1' },
];
