import { RuleTester } from './rule-tester.mjs'
import rule from './arrival-place.mjs'

const ruleTester = new RuleTester({
  eslintCompat: true,
  languageOptions: { sourceType: 'module', parserOptions: { lang: 'jsx' } },
})

const inView = (jsx) => `const View = () => <div>${jsx}</div>`

ruleTester.run('arrival-place', rule, {
  valid: [
    inView(`<Arrival>{error && <Alert>{error}</Alert>}</Arrival>`),
    inView(`<AnimatePresence>{error ? <HeightArrival><FieldError>{error}</FieldError></HeightArrival> : null}</AnimatePresence>`),
    inView(`<Alert>{t('always')}</Alert>`),
    inView(`{error && <span role="alert">{error}</span>}`),
    inView(`{error && <p role="alert" className="arrives text-sm">{error}</p>}`),
    inView(`{error && <FloatingNote role="alert">{error}</FloatingNote>}`),
    inView(`{error ? <Alert>{error}</Alert> : <List />}`),
    inView(`{ready && <p>{t('ready')}</p>}`),
    inView(`<ShareDialog open={open} onOpenChange={setOpen} />`),
    inView(`{mayShare && <ShareDialog open={open} onOpenChange={setOpen} />}`),
    inView(`<WhileOpen value={file}>{(shown, open) => <FileDialog open={open} file={shown} />}</WhileOpen>`),
    inView(`<Dialog open={file !== null}><DialogContent>{file && <FileForm file={file} />}</DialogContent></Dialog>`),
    inView(`<Dialog>{mayAsk && <DialogTrigger />}<DialogContent /></Dialog>`),
    inView(`<Dialog open={open}>{mayAsk && <DialogTrigger />}<DialogContent /></Dialog>`),
    inView(`<Arrival><>{error && <Alert>{error}</Alert>}</></Arrival>`),
  ],
  invalid: [
    { code: inView(`{error && <Alert>{error}</Alert>}`), errors: [{ messageId: 'announced' }] },
    { code: inView(`{error ? <FieldError>{error}</FieldError> : null}`), errors: [{ messageId: 'announced' }] },
    { code: inView(`{ok ? undefined : <p role="alert">{t('failed')}</p>}`), errors: [{ messageId: 'announced' }] },
    { code: inView(`{error && <><Alert>{error}</Alert></>}`), errors: [{ messageId: 'announced' }] },
    { code: inView(`<WhileOpen value={file}>{(shown) => <p>{shown.error && <Alert>{shown.error}</Alert>}</p>}</WhileOpen>`), errors: [{ messageId: 'announced' }] },
    { code: inView(`<AnimatePresence><motion.div><p>{error && <Alert>{error}</Alert>}</p></motion.div></AnimatePresence>`), errors: [{ messageId: 'announced' }] },
    { code: inView(`{file && <FileDialog open file={file} />}`), errors: [{ messageId: 'window' }] },
    { code: inView(`{file && <FileDialog open={true} file={file} />}`), errors: [{ messageId: 'window' }] },
    { code: inView(`{mayShare && open && <ShareDialog open={open} onOpenChange={setOpen} />}`), errors: [{ messageId: 'window' }] },
    { code: inView(`{open ? <FilterSheet open={open} /> : null}`), errors: [{ messageId: 'window' }] },
    { code: inView(`<Dialog open={file !== null}>{file && <FileForm file={file} />}</Dialog>`), errors: [{ messageId: 'panel' }] },
    { code: inView(`<Sheet open={open}>{file ? <SheetContent>{file.name}</SheetContent> : null}</Sheet>`), errors: [{ messageId: 'panel' }] },
  ],
})
