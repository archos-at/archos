(() => {
  const initialize = mermaid.initialize.bind(mermaid);
  mermaid.initialize = (config = {}) => initialize({ ...config, output: { cssVariables: false, ...config.output } });
  mermaid.initialize();
})();
