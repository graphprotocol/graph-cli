import os from 'node:os';
import path from 'node:path';
import fs from 'fs-extra';
import immutable from 'immutable';
import { expect, test } from 'vitest';
import Protocol from '../protocols/index.js';
import Compiler from './index.js';

test('preserves the contents of same-named ABI files in data sources and templates', async () => {
  const sourceDir = await fs.mkdtemp(path.join(os.tmpdir(), 'graph-abi-'));
  try {
    await fs.ensureSymlink(
      path.resolve(import.meta.dirname, '../../../ts'),
      path.join(sourceDir, 'node_modules/@graphprotocol/graph-ts'),
      'junction',
    );
    await fs.outputFile(
      path.join(sourceDir, 'schema.graphql'),
      'type Token @entity(immutable: true) { id: ID! }',
    );
    const abis = [
      { name: 'TokenV1', file: 'v1/Token.json' },
      { name: 'TokenV2', file: 'v2/Token.json' },
      { name: 'Other', file: 'Other.json' },
    ];
    for (const abi of abis) {
      await fs.outputJson(path.join(sourceDir, abi.file), [{ type: 'event', name: abi.name }]);
    }
    const mapping = { file: 'mapping.wasm', abis };
    const manifest = immutable.fromJS({
      schema: { file: 'schema.graphql' },
      dataSources: [{ name: 'Token', mapping }],
      templates: [{ name: 'TokenTemplate', mapping }],
    }) as immutable.Map<string, unknown>;
    const outputDir = path.join(sourceDir, 'build');
    const protocol = new Protocol('ethereum');
    const compiler = new Compiler({
      ipfs: undefined,
      subgraphManifest: path.join(sourceDir, 'subgraph.yaml'),
      outputDir,
      outputFormat: 'wasm',
      skipMigrations: true,
      protocol,
    });

    const result = await compiler.writeSubgraphToOutputDirectory(protocol, manifest);
    for (const group of ['dataSources', 'templates']) {
      const entry = result.get(group).first();
      for (const abi of entry.getIn(['mapping', 'abis'])) {
        const file = abi.get('file');
        expect(await fs.readJson(path.join(outputDir, file))).toEqual([
          { type: 'event', name: abi.get('name') },
        ]);
        if (abi.get('name') === 'Other') {
          expect(file).toBe(path.join(entry.get('name'), 'Other.json'));
        }
      }
    }
  } finally {
    await fs.remove(sourceDir);
  }
});
