import { expect, test } from 'claude-code/testing'

const PANE = {
  plugin: 'git-graph-pane',
  component: 'Pane',
  requestId: 'git-graph',
  props: {
    title: 'Git',
    isFocused: false,
    bodyColumns: 80,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  },
} as const

for (const surface of ['terminal', 'desktop', 'mobile'] as const) {
  test(`the empty pane draws on ${surface}`, async $ => {
    const ui = await $.ui.mount({ ...PANE, surface })
    try {
      expect((await ui.find({ type: 'Text', text: /読み込み中/ }))?.text).toBe('読み込み中…')
    } finally {
      await ui.unmount()
    }
  })
}
