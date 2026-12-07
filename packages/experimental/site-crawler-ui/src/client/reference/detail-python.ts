/** Export a Python equivalent of the configured declarative detail selectors. */
import type { DetailDraft } from './store.tsx'

/** @param draft - Detail page URL and saved field selectors.
 * @returns A standalone script supporting both live URLs and captured HTML.
 */
export function genDetailPy(draft: DetailDraft): string {
  const literal = (value: string) => JSON.stringify(value)
  const assignments = draft.fields.map(field => {
    const options = [
      ...(field.attribute ? [`attribute=${literal(field.attribute)}`] : []),
      ...(field.multiple ? ['multiple=True'] : []),
      ...(field.required ? ['required=True'] : []),
    ]
    const args = [literal(field.key), literal(field.selector), ...options].join(', ')
    return `    fields[${literal(field.key)}] = read(${args})`
  })
  return `import argparse
import json
import sys
from urllib.request import Request, urlopen

from bs4 import BeautifulSoup


def extract_detail(body):
    document = BeautifulSoup(body, "html.parser")

    def read(name, selector, attribute=None, multiple=False, required=False):
        matches = document.select(selector, limit=0 if multiple else 1)
        values = []
        for element in matches:
            value = element.get(attribute, "") if attribute else element.get_text()
            if isinstance(value, list):
                value = " ".join(value)
            if value.strip():
                values.append(value.strip())
        if required and not values:
            raise ValueError(f"Missing required field {name}: {selector}")
        return values if multiple else next(iter(values), "")

    fields = {}
${assignments.join('\n')}
    return fields


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("target", nargs="?")
    parser.add_argument("--url")
    parser.add_argument("--page", type=int, default=1)
    parser.add_argument("--sample", action="store_true")
    args = parser.parse_args()
    if args.sample:
        body = sys.stdin.read()
    else:
        target = args.url or args.target or ${literal(draft.sampleUrl)}
        with urlopen(Request(target, headers={"User-Agent": "HarnessCrawler/1.0"}), timeout=30) as response:
            body = response.read()
    print(json.dumps(extract_detail(body), ensure_ascii=False))
`
}
