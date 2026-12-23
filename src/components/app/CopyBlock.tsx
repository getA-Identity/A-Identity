import { CodeBlock } from '../site/CodeBlock'

/** A command with its name and one line about it. The site's own code block, under the console's older props. */
export default function CopyBlock({ title, subtitle, text }: { title: string; subtitle: string; text: string }) {
  return <CodeBlock title={title} note={subtitle} code={text} />
}
