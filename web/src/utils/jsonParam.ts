import { JSONParse } from './jsonParse';

/** A value from a JSON params string such as `defaultParams`. */
export const jsonParam = (
  label: string,
  params: string | undefined
): unknown => {
  const json = JSONParse(params) as Record<string, unknown>;
  if (json[label] === undefined) return undefined;
  if (typeof json[label] !== 'string' || json[label] === '') return json[label];
  const tmp = JSONParse(json[label]);
  //because of a bug in setParam that went out with the beta...handle this
  return typeof tmp === 'string' ? JSONParse(tmp) : tmp;
};
