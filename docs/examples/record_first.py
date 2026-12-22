"""运行 python3 docs/examples/record_first.py，依赖 Pydantic 2。旧版对照，主验证入口为 record-first。"""
from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator


class Strict(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid", frozen=True)


class Invoice(Strict):
    record_id: str = Field(min_length=1)
    invoice_no: str = Field(min_length=1)
    net_fen: int = Field(ge=0)
    tax_rate_bp: int = Field(ge=0)
    total_fen: int = Field(ge=0)

    @model_validator(mode="after")
    def check_total(self):
        tax = (self.net_fen * self.tax_rate_bp + 5000) // 10000
        if self.total_fen != self.net_fen + tax:
            raise ValueError("价税合计与规则不符")
        return self


class Input(Strict):
    version: str
    policy: str
    record: Invoice


def make_question(data: Input):
    row = data.record
    return {
        "key": (data.version, data.policy, row.record_id, "total"),
        "prompt": f"{row.invoice_no} 的价税合计是多少元？",
        "gold_fen": row.total_fen,
        "requires": (row.record_id, "total_fen"),
    }


def bind(question, version, positions):
    if version != question["key"][0]:
        raise ValueError("版本不一致")
    return positions.get(question["requires"])


def main():
    fields = dict(record_id="inv-0042", invoice_no="FP20260042",
                  net_fen=1000000, tax_rate_bp=1300, total_fen=1130000)
    payload = dict(version="R1", policy="v1", record=fields)
    question = make_question(Input(**payload))
    assert question["gold_fen"] == 1130000
    for bad in [dict(payload, file_url="private.pdf"),
                dict(payload, record=dict(fields, total_fen=1)),
                dict(payload, record=dict(fields, net_fen="1000000"))]:
        try:
            Input(**bad)
        except ValidationError:
            continue
        raise AssertionError("无效输入未被拒绝")
    # 以下为渲染完成后的示例映射。文件和位置不进入 make_question。
    key = ("inv-0042", "total_fen")
    mappings = [{key: "PDF:p1:total"}, {key: "XLSX:明细!A2"}, {}]
    assert [bind(question, "R1", m) for m in mappings] == [
        "PDF:p1:total", "XLSX:明细!A2", None]
    try:
        bind(question, "R2", mappings[0])
    except ValueError:
        pass
    else:
        raise AssertionError("跨版本绑定未被拒绝")
    print("PASS 1 question / 2 mapped / 1 missing")


if __name__ == "__main__":
    main()
