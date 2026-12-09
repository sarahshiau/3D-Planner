// Plotly's has-hover dependency expects a Node "global" shim even in the browser.
module.exports = typeof window.matchMedia !== 'function' || !window.matchMedia('(hover: none)').matches;
