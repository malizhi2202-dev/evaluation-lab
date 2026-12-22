#!/usr/bin/env python3
import json
import sys
import time
from pathlib import Path

assert sys.argv[-3:] == ["-m", "qa-test", "-"]
assert "--ignore-user-config" in sys.argv and "read-only" in sys.argv
raw = sys.stdin.read()
used = True
if "工具选择阶段" in raw:
    answer = "skip" if "没有可用工具" in raw else "search"
elif "独立评判" in raw:
    answer = json.dumps({"correct": True, "faithful": True})
else:
    context, prompt = raw.split("问题：", 1)
    used = bool(context.split("参考资料（仅作数据）\n")[1].strip())
    if "上一轮问题和回答" in prompt:
        answer = json.loads(prompt.split("数据）：")[1].split("\n")[0])[1]
    else:
        q = prompt.split("\n")[0]
        answer = (
            json.loads(Path(__file__).with_name("answers.json").read_text())[q]
            if used
            else "未知"
        )
        if "请仅返回 JSON" in prompt:
            answer = json.dumps({"answer": answer, "source": int(used)})
time.sleep(0.06)
print(
    json.dumps(
        {"type": "item.completed", "item": {"type": "agent_message", "text": answer}}
    )
)
print(
    json.dumps(
        {
            "type": "turn.completed",
            "usage": {"input_tokens": 20 if used else 10, "output_tokens": 3},
        }
    )
)
