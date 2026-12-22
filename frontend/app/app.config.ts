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
    // More tabs than fit (phones): scroll sideways instead of cutting the labels
    tabs: {
      slots: {
        root: 'items-start overflow-x-auto overflow-y-hidden pb-px',
        list: 'min-w-max',
      },
    },
    button: {
      slots: {
        base: 'cursor-pointer',
      },
    },
  },
})
