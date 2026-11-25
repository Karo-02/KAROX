import { Input } from '@renderer/components/ui/input'
import { type ComponentProps, useEffect, useState } from 'react'

/**
 * Split typed text into lowercase extensions: commas, semicolons and spaces
 * separate them, and a leading `.` or `*.` is dropped. Invalid entries are
 * kept so the settings schema can report them.
 */
export function parseFileTypes(text: string): string[] {
  const types = text
    .split(/[\s,;]+/)
    .map((entry) => entry.replace(/^\*?\./, '').toLowerCase())
    .filter((entry) => entry.length > 0)
  return [...new Set(types)]
}

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((entry, index) => entry === b[index])
}

interface ClipboardFileTypesInputProps
  extends Omit<ComponentProps<typeof Input>, 'value' | 'onChange'> {
  value: readonly string[]
  onChange: (types: string[]) => void
}

/** Free-text editor for a list of file extensions. */
export function ClipboardFileTypesInput({
  value,
  onChange,
  ...props
}: ClipboardFileTypesInputProps) {
  const [text, setText] = useState(() => value.join(', '))

  // Follow changes made elsewhere (a reset or a rebased draft) without
  // rewriting what the user is in the middle of typing.
  useEffect(() => {
    setText((current) =>
      sameList(parseFileTypes(current), value) ? current : value.join(', ')
    )
  }, [value])

  return (
    <Input
      {...props}
      value={text}
      spellCheck={false}
      autoCapitalize="off"
      onChange={(event) => {
        setText(event.target.value)
        onChange(parseFileTypes(event.target.value))
      }}
    />
  )
}
