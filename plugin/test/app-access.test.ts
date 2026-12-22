import assert from 'node:assert/strict';
import { test } from 'node:test';
import { APP_ACCESS_RULES } from '../src/settings/app-access-constants.ts';
import { appAccessFrom } from '../src/settings/app-access.ts';
import { globalSchema } from '../src/settings/plugin-settings-schema/index.ts';

test('connected apps ask for everything until a setting says Allow', () => {
  assert.deepEqual(appAccessFrom({}), { add: false, edit: false, delete: false, import: false });
  assert.deepEqual(appAccessFrom({ appEdit: 'Allow', appDelete: 'allow' }), {
    ...{ add: false, edit: true, delete: false, import: false },
  });

  const schema = globalSchema([]);
  for (const { setting } of APP_ACCESS_RULES) {
    assert.equal(schema.find(({ key }) => key === setting)?.default, 'Ask', setting);
  }
});
