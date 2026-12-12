import TaskMarkdown from "../TaskMarkdown";

const examples = [
  ["Nagłówek", "## Przykład"],
  ["Pogrubienie", "**ważna informacja**"],
  ["Kursywa", "*wskazówka*"],
  ["Lista punktowana", "- Pierwszy punkt\n- Drugi punkt"],
  ["Lista numerowana", "1. Wczytaj dane\n2. Oblicz wynik"],
  ["Kod w zdaniu", "Użyj `len(lista)`."],
  ["Blok kodu", "```python\nfor i in range(3):\n    print(i)\n```"],
  ["Cytat", "> Pamiętaj o wcięciach."],
  ["Link", "[Dokumentacja Pythona](https://docs.python.org/3/)"],
];

export default function TaskMarkdownHelp({ id }: { id: string }) {
  return <div className="editor-markdown-help">
    <p id={id}>Możesz formatować tekst za pomocą Markdown: dodawać nagłówki, pogrubienie, listy i przykłady kodu.</p>
    <details>
      <summary>Jak formatować tekst? Zobacz przykłady</summary>
      <p>Wpisz składnię bezpośrednio w polu opisu, teorii lub treści zadania. Uczeń zobaczy sformatowany tekst. Pusty wiersz oddziela akapity.</p>
      <div className="editor-markdown-examples"><table>
        <caption>Ściąga formatowania Markdown</caption>
        <thead><tr><th scope="col">Formatowanie</th><th scope="col">Co wpisać</th><th scope="col">Jak zobaczy to uczeń</th></tr></thead>
        <tbody>{examples.map(([label, source]) => <tr key={label}>
          <th scope="row">{label}</th><td><pre>{source}</pre></td><td><TaskMarkdown>{source}</TaskMarkdown></td>
        </tr>)}</tbody>
      </table></div>
      <p>Blok kodu otocz trzema znakami <code>```</code> w osobnych wierszach. Po znakach otwierających możesz dopisać <code>python</code>. Zachowaj wcięcia wewnątrz kodu.</p>
    </details>
  </div>;
}
