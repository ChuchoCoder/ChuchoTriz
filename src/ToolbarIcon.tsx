const paths = {
  heatmap: "M1.5 2h13v12h-13zM7 2v12m0-7h7.5M10.5 7v7",
  settings: "M6.7 1h2.6l.5 2 1.3.7 2-.6 1.3 2.3-1.5 1.4v1.5l1.5 1.4-1.3 2.3-2-.6-1.3.7-.5 2H6.7l-.5-2-1.3-.7-2 .6-1.3-2.3 1.5-1.4V6.8L1.6 5.4l1.3-2.3 2 .6L6.2 3l.5-2ZM10.5 8a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z",
  simulator: "M3 1.5h10v13H3zM5.5 4h5M5.5 7h.5m4 0h.5m-5 3h.5m4 0h.5m-5 2h.5m4 0h.5",
  operations: "M3 2h10v12H3zM5.5 5h5m-5 3h5m-5 3h3",
  loadTicket: "M7 5V2.5h7v11H7V11m2-5.5h3m-3 5h3M2 8h9m-2-2 2 2-2 2",
  narrowWidth: "M3 7h10M3 9h10M8 2v3m-2-2 2 2 2-2M8 14v-3m-2 2 2-2 2 2",
  widenWidth: "M3 7h10M3 9h10M8 5V2m-2 2 2-2 2 2M8 11v3m-2-2 2 2 2-2",
  presets: "M9 1.5 3 9h4l-1 5.5L13 7H9z",
  strategy: "M8 2 2 5l6 3 6-3-6-3ZM2 8l6 3 6-3M2 11l6 3 6-3",
  quotes: "M4 2v3m0 5v4m8-12v5m0 5v2M2 5h4v5H2zM10 7h4v5h-4z",
  position: "M2 5h12v8H2zM6 5V3h4v2M2 8l6 2 6-2",
  build: "M2 2h4v4H2zM10 2h4v4h-4zM2 10h4v4H2zM12 10v4m-2-2h4",
  analysis: "M2 2v12h12M5 10l3-4 3 2 3-5",
  alert: "M8 2 1.7 13h12.6L8 2ZM8 6v2.7m0 2.1h.01",
  curve: "M2 2v12h12M4.5 11c1.7-4 4.4-6.3 8.8-7.1",
  clear: "M2.5 4h11M6 4V2h4v2M4 4l.8 10h6.4L12 4M6.5 7v4m3-4v4",
  new: "M9 2H3v12h10V6L9 2zm0 0v4h4M6 10h4m-2-2v4",
  refresh: "M13.5 2.5V6H10M2.5 13.5V10H6M2.8 6a5.5 5.5 0 0 1 9-2.3l1.7 2.2M13.2 10a5.5 5.5 0 0 1-9 2.3l-1.7-2.2",
  banknote: "M1.5 4h13v8h-13zM10 8a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM4 8h.1m7.8 0h.1",
  exchange: "M2 5h12m-3-3 3 3-3 3m3 3H2m3-3-3 3 3 3",
  bank: "M2 5.5h12L8 2 2 5.5ZM3.5 8v4m4.5-4v4m4.5-4v4M2 14h12",
  globe: "M14 8A6 6 0 1 1 2 8a6 6 0 0 1 12 0ZM2 8h12M8 2c3.5 3 3.5 9 0 12-3.5-3-3.5-9 0-12Z",
  pin: "M12.5 6.5c0 3-4.5 7.5-4.5 7.5S3.5 9.5 3.5 6.5a4.5 4.5 0 1 1 9 0ZM8 6.5h.01",
  building: "M3 14V2h10v12M2 14h12M6 5h.01m4 0h.01M6 8h.01m4 0h.01M7 14v-3h2v3",
  plus: "M8 3v10M3 8h10",
  edit: "M3 10.5l7.8-7.8a1.4 1.4 0 0 1 2 0l.5.5a1.4 1.4 0 0 1 0 2L5.5 13 2 14l1-3.5ZM9.5 4l2.5 2.5",
  check: "M3 8l3.2 3.2L13 4.5",
  close: "M4 4l8 8m0-8-8 8",
  back: "M14 8H2m5-5L2 8l5 5",
  undo: "M6 3L2 7l4 4M2 7h8a4 4 0 0 1 4 4v2",
  clipboard: "M5 3H3v11h10V3h-2M5 2h6v3H5zM6 8h4m-4 3h4",
  chevronDown: "M3.5 6l4.5 4.5L12.5 6",
  chevronUp: "M3.5 10l4.5-4.5 4.5 4.5",
};

export default function ToolbarIcon({ name }: { name: keyof typeof paths }) {
  return <svg className="ct-tool-icon" aria-hidden="true" focusable="false"
    width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor"
    strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d={paths[name]} />
  </svg>;
}
