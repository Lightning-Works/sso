/** The 12 words, numbered in order. */
export function DiviPhrase({ phrase }: { phrase: string }) {
  return (
    <ol className="lw-phrase">
      {phrase.split(' ').map((word, i) => <li key={i}><span>{i + 1}</span>{word}</li>)}
    </ol>
  )
}
