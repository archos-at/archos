module.exports = {
  plugins: {
    '@tailwindcss/postcss': {},
    [require.resolve('./config/postcss/squircle-corners.cjs')]: {},
    [require.resolve('./config/postcss/guarded-starting-style.cjs')]: {},
  },
}
