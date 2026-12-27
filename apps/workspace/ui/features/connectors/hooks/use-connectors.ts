'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { changeToolSetting, listConnectors } from '@/adapters/api/connectors-client'
import type { ConnectorList, ConnectorSettingChange, ConnectorView } from '@/lib/connectors/wire'
import { withSettings } from '../lib/tool-groups'

export interface Connectors {
  list: ConnectorList | null
  failed: boolean
  load: () => Promise<void>
  put: (connector: ConnectorView) => void
  /** Shows the setting at once and saves one after the other. After the last one it shows what the server has. */
  changeSetting: (connector: ConnectorView, change: ConnectorSettingChange) => Promise<void>
  drop: (id: string) => void
}

interface Saving {
  confirmed: ConnectorView
  open: number
  last: Promise<void>
}

const settingsOf = ({ tools }: ConnectorView) => new Map(tools.map((tool) => [tool.name, tool.setting]))

export function useConnectors(initial?: ConnectorList): Connectors {
  const [list, setList] = useState<ConnectorList | null>(initial ?? null)
  const [failed, setFailed] = useState(false)
  const edits = useRef(0)
  const savings = useRef(new Map<string, Saving>())

  const load = useCallback(async (): Promise<void> => {
    try {
      let asOf: number
      let read: ConnectorList
      do {
        asOf = edits.current
        read = await listConnectors()
      } while (asOf !== edits.current)
      edits.current += 1
      setList(read)
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const edit = useCallback((next: (connectors: ConnectorView[]) => ConnectorView[]): void => {
    edits.current += 1
    setList((current) => current && { ...current, connectors: next(current.connectors) })
  }, [])

  const put = useCallback(
    (connector: ConnectorView): void =>
      edit((connectors) =>
        connectors.some((one) => one.id === connector.id)
          ? connectors.map((one) => (one.id === connector.id ? connector : one))
          : [...connectors, connector],
      ),
    [edit],
  )
  const changeSetting = useCallback(
    async (connector: ConnectorView, change: ConnectorSettingChange): Promise<void> => {
      const { id } = connector
      const show = (settings: ReturnType<typeof settingsOf>): void =>
        edit((connectors) => connectors.map((one) => (one.id === id ? withSettings(one, settings) : one)))
      const saving = savings.current.get(id) ?? { confirmed: connector, open: 0, last: Promise.resolve() }
      savings.current.set(id, saving)
      saving.open += 1
      show(new Map(change.tools.map((tool) => [tool, change.setting])))
      const saved = saving.last.then(async () => {
        saving.confirmed = await changeToolSetting(id, change)
      })
      saving.last = saved.catch(() => undefined)
      try {
        await saved
      } finally {
        saving.open -= 1
        if (saving.open === 0) {
          savings.current.delete(id)
          show(settingsOf(saving.confirmed))
        }
      }
    },
    [edit],
  )
  const drop = useCallback((id: string): void => edit((connectors) => connectors.filter((one) => one.id !== id)), [edit])

  return { list, failed, load, put, changeSetting, drop }
}
