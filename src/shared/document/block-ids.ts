type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

interface Repair {
  used: Set<string>;
  mint: () => string;
  count: number;
}

function freshId(repair: Repair): string {
  let id = repair.mint();
  while (id === '' || repair.used.has(id)) {
    id = repair.mint();
  }
  repair.used.add(id);
  return id;
}

function repairBlocks(blocks: readonly unknown[], repair: Repair): readonly unknown[] {
  let changed = false;
  const next = blocks.map((block) => {
    if (!isObject(block)) {
      return block;
    }
    let out: Json = block;
    const id = typeof block.id === 'string' ? block.id : '';
    if (id === '' || repair.used.has(id)) {
      out = { ...block, id: freshId(repair) };
      repair.count += 1;
    } else {
      repair.used.add(id);
    }
    if (out.type === 'columns' && Array.isArray(out.columns)) {
      const columns = out.columns.map((column: unknown) => {
        if (!isObject(column) || !Array.isArray(column.blocks)) {
          return column;
        }
        const inner = repairBlocks(column.blocks, repair);
        return inner === column.blocks ? column : { ...column, blocks: inner };
      });
      if (columns.some((column: unknown, index: number) => column !== (out.columns as unknown[])[index])) {
        out = { ...out, columns };
      }
    }
    if (out !== block) {
      changed = true;
    }
    return out;
  });
  return changed ? next : blocks;
}

/**
 * Give every block, including the ones inside columns, an id no other block or
 * the header and footer uses. The first holder keeps its id. Nothing is copied
 * when the ids are already unique.
 */
export function repairRepeatedBlockIds<D extends { header: unknown; footer: unknown; blocks: readonly unknown[] }>(
  document: D,
  mint: () => string,
): { document: D; repaired: number } {
  const repair: Repair = { used: new Set<string>(), mint, count: 0 };
  const header = document.header;
  let footer = document.footer;
  if (isObject(header) && typeof header.id === 'string') {
    repair.used.add(header.id);
  }
  if (isObject(footer) && typeof footer.id === 'string') {
    if (repair.used.has(footer.id)) {
      footer = { ...footer, id: freshId(repair) };
      repair.count += 1;
    } else {
      repair.used.add(footer.id);
    }
  }
  const blocks = repairBlocks(document.blocks, repair);
  if (repair.count === 0) {
    return { document, repaired: 0 };
  }
  return { document: { ...document, header, footer, blocks } as D, repaired: repair.count };
}

/** A copy of one block, and of any blocks inside its columns, with new ids. */
export function withNewBlockIds<B extends Json>(block: B, mint: () => string): B {
  const copy: Json = { ...block, id: mint() };
  if (copy.type === 'columns' && Array.isArray(copy.columns)) {
    copy.columns = copy.columns.map((column: unknown) => {
      if (!isObject(column) || !Array.isArray(column.blocks)) {
        return column;
      }
      return {
        ...column,
        blocks: column.blocks.map((inner: unknown) => (isObject(inner) ? withNewBlockIds(inner, mint) : inner)),
      };
    });
  }
  return copy as B;
}

/** The block a failure path such as /blocks/3/columns/0/blocks/1/id points at. */
export function blockAtPath(document: { blocks?: readonly unknown[] } | undefined, path: string): Json | null {
  if (document === undefined || !Array.isArray(document.blocks)) {
    return null;
  }
  const parts = path.split('/').filter((part) => part.length > 0);
  let blocks: readonly unknown[] = document.blocks;
  let found: Json | null = null;
  let index = 0;
  while (parts[index] === 'blocks' || parts[index] === 'columns') {
    if (parts[index] === 'blocks') {
      const block = blocks[Number(parts[index + 1])];
      if (!isObject(block)) {
        return found;
      }
      found = block;
      index += 2;
      continue;
    }
    const column = found !== null && Array.isArray(found.columns) ? (found.columns as unknown[])[Number(parts[index + 1])] : null;
    if (!isObject(column) || !Array.isArray(column.blocks)) {
      return found;
    }
    blocks = column.blocks;
    index += 2;
  }
  return found;
}
