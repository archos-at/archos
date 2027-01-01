import { PROGRAM_VERSION } from '../../src/config/product.ts'

/** A version that starts, says what it is, and then cannot do its work. */
if (process.argv[2] === '--version') console.log(PROGRAM_VERSION)
else process.exit(7)
