import { Suspense } from 'react'
import { connection } from 'next/server'

async function FilesOfTheProject() {
  await connection()
  return <p>Files of the project</p>
}

export default function Documents() {
  return (
    <main>
      <h1>Documents</h1>
      <Suspense fallback={<p>Loading files</p>}>
        <FilesOfTheProject />
      </Suspense>
    </main>
  )
}
