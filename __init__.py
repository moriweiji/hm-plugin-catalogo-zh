"""Hermes plugin: catalogo-zh

只提供桌面 UI 页面与命令面板入口，不注册工具、不注册 hook。
翻译在渲染进程完成（Google → MyMemory → 原文），后端不参与。
"""


def register(toolset) -> None:
    """插件加载时调用；本插件无需注册任何工具或钩子。"""
    return None
