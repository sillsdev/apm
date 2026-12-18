import { useCallback } from 'react';
import { JSONParse } from './jsonParse';
import { jsonParam } from './jsonParam';

interface JsonParamResults {
  getParam: (label: string, params: string | undefined) => unknown;
  setParam: (
    label: string,
    value: unknown,
    params: string | undefined
  ) => string | undefined;
  willSetParam: (
    label: string,
    value: unknown,
    params: string | undefined
  ) => boolean;
}

export const useJsonParams = (): JsonParamResults => {
  const getParam = jsonParam;

  const setParam = useCallback(
    (
      label: string,
      value: unknown,
      params: string | undefined
    ): string | undefined => {
      const jsonParse = JSONParse(params);
      const json = jsonParse as Record<string, unknown>;

      if (value !== undefined) {
        const tmp = JSON.stringify(value);
        if (tmp !== json[label]) {
          json[label] = value;
        }
      } else if ((json[label] ?? '') !== '') {
        delete json[label];
      }
      return JSON.stringify(json);
    },
    []
  );

  const willSetParam = useCallback(
    (label: string, value: unknown, params: string | undefined): boolean => {
      if (value !== undefined) {
        const tmp = JSON.stringify(value);
        const curVal = JSON.stringify(getParam(label, params));
        if (tmp !== curVal) {
          return true;
        }
      } else {
        const jsonParse = JSONParse(params);
        const json = jsonParse as Record<string, unknown>;
        if ((json[label] ?? '') !== '') {
          return true;
        }
      }
      return false;
    },
    [getParam]
  );
  return { getParam, setParam, willSetParam };
};
