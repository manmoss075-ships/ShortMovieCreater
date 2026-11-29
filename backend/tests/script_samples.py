"""テストで使う台本（今の形）を作る。台本の項目が増えても、ここを直せば済むようにまとめる。"""


def sample_scene(seconds: float = 5, *, narration: str = "a", video_prompt: str = "b", **changes) -> dict:
    """1場面。指定しない項目は短い決まった文字にする。"""
    return {
        "seconds": seconds,
        "scene_purpose": "hook",
        "narration": narration,
        "subtitle": narration,
        "visual_description": "映像の描写",
        "subject": "被写体",
        "action": "動作",
        "environment": "環境",
        "camera": "カメラ",
        "visual_style": "スタイル",
        "video_prompt": video_prompt,
        **changes,
    }


def sample_script(seconds: float = 5, *, title: str = "t", **scene_changes) -> dict:
    """1場面だけの台本。"""
    return {
        "title": title,
        "theme": "テーマ",
        "visual_style": "スタイル",
        "characters": [],
        "scenes": [sample_scene(seconds, **scene_changes)],
    }
