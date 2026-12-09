export async function loadPlotly() {
  const { default: plotly } = await import('./planner-plotly');
  return plotly;
}
