/**
 * Drive `q` builder (ADR-0004 §3, B11 Deliverable 2). The only place that turns values into query
 * text: every string literal is quoted with `'` and `\` escaped, so ids, names and shas can never
 * change the query's structure.
 */

declare const queryBrand: unique symbol;

export interface DriveQuery {
  readonly text: string;
  readonly [queryBrand]: true;
}

function make(text: string): DriveQuery {
  return { text } as DriveQuery;
}

/** `'value'` with `\` and `'` escaped (Drive search syntax). */
export function quote(value: string): string {
  return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

export const Q = {
  and(...parts: readonly DriveQuery[]): DriveQuery {
    if (parts.length === 0) {
      throw new RangeError('Q.and needs at least one part.');
    }
    return make(parts.map((p) => p.text).join(' and '));
  },
  or(...parts: readonly DriveQuery[]): DriveQuery {
    if (parts.length === 0) {
      throw new RangeError('Q.or needs at least one part.');
    }
    return make(`(${parts.map((p) => p.text).join(' or ')})`);
  },
  inParents(folderId: string): DriveQuery {
    return make(`${quote(folderId)} in parents`);
  },
  trashed(value: boolean): DriveQuery {
    return make(`trashed = ${value ? 'true' : 'false'}`);
  },
  appProp(key: string, value: string): DriveQuery {
    return make(`appProperties has { key=${quote(key)} and value=${quote(value)} }`);
  },
  name(value: string): DriveQuery {
    return make(`name = ${quote(value)}`);
  },
  mimeType(value: string): DriveQuery {
    return make(`mimeType = ${quote(value)}`);
  },
};
