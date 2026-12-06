/** Python editor embedded in the collection rule form. */
import { useEffect, useRef } from 'react'
import { basicSetup } from 'codemirror'
import { python } from '@codemirror/lang-python'
import { indentWithTab } from '@codemirror/commands'
import { Annotation, Compartment, EditorState, Transaction } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'

const externalEdit = Annotation.define<boolean>()
const layout = EditorView.theme({
  '&': { height: '420px', fontSize: '13px' },
  '.cm-scroller': { overflow: 'auto' },
  '.cm-content': { padding: '10px 0' },
})

interface Props {
  readonly label: string
  readonly value: string
  readonly readOnly: boolean
  readonly onChange: (value: string) => void
}

/** @param props - the script and its editing state. @returns the Python code editor. */
export function PythonEditor({ label, value, readOnly, onChange }: Props) {
  const parent = useRef<HTMLDivElement>(null)
  const editor = useRef<EditorView | undefined>(undefined)
  const access = useRef(new Compartment())
  const callback = useRef(onChange)

  useEffect(() => { callback.current = onChange }, [onChange])

  useEffect(() => {
    if (!parent.current) return
    const view = new EditorView({
      parent: parent.current,
      extensions: [
        basicSetup,
        python(),
        keymap.of([indentWithTab]),
        layout,
        access.current.of([]),
        EditorView.updateListener.of(update => {
          if (update.docChanged && !update.transactions.some(transaction => transaction.annotation(externalEdit))) {
            callback.current(update.state.doc.toString())
          }
        }),
      ],
    })
    editor.current = view
    return () => {
      editor.current = undefined
      view.destroy()
    }
  }, [])

  useEffect(() => {
    const view = editor.current
    if (!view || view.state.doc.toString() === value) return
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: value },
      annotations: [externalEdit.of(true), Transaction.addToHistory.of(false)],
    })
  }, [value])

  useEffect(() => {
    editor.current?.dispatch({
      effects: access.current.reconfigure([
        EditorState.readOnly.of(readOnly),
        EditorView.contentAttributes.of({ 'aria-label': label, 'aria-readonly': String(readOnly) }),
      ]),
    })
  }, [label, readOnly])

  return <div ref={parent} />
}
