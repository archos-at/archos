module.exports = {
  plugins: {
    '@tailwindcss/postcss': {},
    [require.resolve('./config/postcss/squircle-corners.cjs')]: {},
  },
}
