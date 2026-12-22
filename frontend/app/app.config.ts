export default defineAppConfig({
  ui: {
    colors: {
      primary: 'teal',
      secondary: 'sky',
      success: 'emerald',
      info: 'sky',
      warning: 'amber',
      error: 'rose',
      neutral: 'slate',
    },
    card: {
      slots: {
        root: 'rounded-xl',
      },
    },
    // The default layout stacks banners above the dashboard group, so the panels must not insist on a full viewport height.
    dashboardPanel: {
      slots: {
        root: 'min-h-0',
      },
    },
    dashboardSidebar: {
      slots: {
        root: 'min-h-0',
      },
    },
    button: {
      slots: {
        base: 'cursor-pointer',
      },
    },
  },
})
