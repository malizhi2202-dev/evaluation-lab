import { useEffect, useRef } from "react";
import { init, use } from "echarts/core";
import { BarChart, LineChart } from "echarts/charts";
import {
  GridComponent,
  TooltipComponent,
  LegendComponent,
} from "echarts/components";
import { SVGRenderer } from "echarts/renderers";
use([
  BarChart,
  LineChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  SVGRenderer,
]);
type Series = {
  labels: string[];
  series: (number | null)[][];
  axis?: "line" | "bar" | "horizontal";
  suffix?: string;
  onPick?: (i: number) => void;
};
export default function Chart({
  labels,
  series,
  axis = "line",
  suffix = "",
  onPick,
}: Series) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const chart = init(el.current!, undefined, { renderer: "svg" });
    const horizontal = axis === "horizontal";
    const category = {
      type: "category",
      data: labels,
      axisTick: { show: false },
      axisLine: { lineStyle: { color: "#dde4f0" } },
      axisLabel: { color: "#475471", fontSize: 11, hideOverlap: true },
    };
    const value = {
      type: "value",
      min: 0,
      axisLabel: {
        formatter: "{value}" + suffix,
        color: "#52617d",
        fontSize: 11,
      },
      splitLine: { lineStyle: { color: "#e5ebf4" } },
    };
    chart.setOption({
      animation: false,
      color: ["#7952c8", "#135ff1"],
      grid: { left: 10, right: 28, top: 48, bottom: 16, containLabel: true },
      tooltip: { trigger: "axis", confine: true, renderMode: "richText" },
      legend: {
        top: 0,
        right: 0,
        icon: "roundRect",
        itemWidth: 13,
        itemHeight: 10,
        textStyle: { color: "#34415c" },
      },
      xAxis: horizontal ? value : category,
      yAxis: horizontal ? category : value,
      series: series.map((row, i) => ({
        name: i ? "B · 候选方案" : "A · 基线方案",
        type: axis === "line" ? "line" : "bar",
        data: row,
        barMaxWidth: horizontal ? 16 : 38,
        symbolSize: 6,
        showSymbol: labels.length < 60,
        smooth: false,
        lineStyle: { width: 2, type: i ? "solid" : "dashed" },
        label: {
          show: axis !== "line" && !horizontal && labels.length <= 4,
          position: "top",
          fontSize: 11,
          formatter: "{c}" + suffix,
        },
        itemStyle: { borderRadius: 2 },
      })),
    });
    chart.on("click", (p) => onPick?.(p.dataIndex));
    const observer = new ResizeObserver(() => chart.resize());
    observer.observe(el.current!);
    return () => {
      observer.disconnect();
      chart.dispose();
    };
  }, [labels, series, axis, suffix, onPick]);
  return (
    <div
      className="chart"
      ref={el}
      role="img"
      aria-label={
        "基线与候选趋势，共 " + labels.length + " 个位置，数据另见明细表"
      }
    />
  );
}
