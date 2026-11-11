from app.agents.script_writer import script_writer
from app.schemas.script import Script, ScriptRequest


def create_script(request: ScriptRequest) -> Script:
    """テーマから台本を作る。"""
    result = script_writer.invoke({"request": request})
    return result["script"]
