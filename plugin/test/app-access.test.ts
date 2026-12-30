import assert from 'node:assert/strict';
import { test } from 'node:test';
import { APP_ACCESS_RULES } from '../src/settings/app-access-constants.ts';
import { appAccessFrom, movedAppAccess } from '../src/settings/app-access.ts';
import { globalSchema } from '../src/settings/plugin-settings-schema/index.ts';

test('connected apps ask for everything until a box is ticked', () => {
  assert.deepEqual(appAccessFrom({}), { add: false, edit: false, delete: false, import: false });
  assert.deepEqual(appAccessFrom({ appAutoEdit: true, appEdit: 'Ask' }), {
    ...{ add: false, edit: true, delete: false, import: false },
  });

  const schema = globalSchema([]);
  for (const { setting } of APP_ACCESS_RULES) {
    assert.equal(schema.find(({ key }) => key === setting)?.default, false, setting);
  }
});

test('choices of the older lists become ticks once, and only Allow becomes a tick', () => {
  const moved = movedAppAccess({ appAdd: 'Ask', appEdit: 'Allow', appDelete: 'allow' });
  assert.deepEqual(moved, {
    ...{ appAutoAdd: false, appAutoEdit: true, appAutoDelete: false },
    ...{ appAdd: null, appEdit: null, appDelete: null },
  });
  assert.equal(movedAppAccess(moved ?? {}), null);
});
