export const MODEL_ROUTES = {
  'bim-check-get': {
    list: 'bim-check-list',
    export: 'bim-checks-export',
  },
  'bim-check-change': {
    confirm: 'bim-check-confirm',
    withdraw: 'bim-check-withdraw',
  },
  'cad-change': {
    preview: 'cad-change-preview',
    apply: 'cad-change-apply',
    revert: 'cad-change-revert',
    withdraw: 'cad-change-withdraw',
    reveal: 'cad-change-reveal',
    check: 'cad-check',
    show: 'cad-show',
    publish: 'cad-publish',
    link: 'cad-link',
    unlink: 'cad-unlink',
    sharing: 'cad-sharing',
    'copies-delete': 'cad-copies-delete',
  },
} as const
