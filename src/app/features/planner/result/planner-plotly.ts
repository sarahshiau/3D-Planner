import plotly from 'plotly.js/lib/core';
import bar from 'plotly.js/lib/bar';
import heatmap from 'plotly.js/lib/heatmap';

// Plotly core registers scatter and provides PNG export.
plotly.register([bar, heatmap]);

export default plotly;
