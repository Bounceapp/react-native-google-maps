/**
 * `dataSet` as the `data-*` attributes React DOM renders, named as `HTMLElement.dataset` names
 * them: `{ fooBar: 'baz' }` is `data-foo-bar="baz"`. react-native-web does the same for a `View`.
 */
export function dataAttributes(
  dataSet: Record<string, string | number | boolean> | undefined
): Record<`data-${string}`, string> {
  const attributes: Record<`data-${string}`, string> = {};
  for (const [key, value] of Object.entries(dataSet ?? {})) {
    attributes[`data-${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`] = String(value);
  }
  return attributes;
}
