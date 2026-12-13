#!/usr/bin/env python3
"""Добавляет в index.html раздел «Бета-тестирование» в профиле и бета-плитки в меню приложений.

Запуск из корня проекта:  python3 patch_beta_profile.py
Скрипт безопасен к повторному запуску и останавливается, если нужный фрагмент не найден.
"""
import sys
from pathlib import Path

PATH = Path("index.html")
MARK = "<!-- beta:start -->"

BETA_SECTION = """ <!-- beta:start -->
 <div class=\"sec\" style=\"padding-left:0\">Бета-тестирование</div>
 <p class=\"hint\" style=\"padding:0 0 6px;text-align:left\">Новые функции до выкладывания. Появятся в меню приложений, когда вы их включите.</p>
 ${QuikBeta.features.map(f=>`<button class=\"sm-g\" style=\"display:flex;justify-content:space-between;align-items:center;width:100%;margin:4px 0\" onclick=\"QuikBeta.toggle('${f.id}');render()\"><span>${f.name}</span><b>${QuikBeta.isOn(f.id)?'Вкл':'Выкл'}</b></button>`).join('')}
 <!-- beta:end -->
 """

TILE_ANCHOR = "'tokens','quikid'];"
TILE_CODE = (
    "'tokens','quikid'];\n"
    " if(QuikBeta.isOn('builder'))keys.push('builder');\n"
    " if(QuikBeta.isOn('store'))keys.push('store');"
)

PROFILE_ANCHOR = '<p class="hint" style="padding:8px 0 0;text-align:left">Баланс:'


def fail(msg):
    print("ОШИБКА:", msg)
    sys.exit(1)


def main():
    if not PATH.exists():
        fail("не найден index.html. Запустите скрипт из корня проекта.")
    s = PATH.read_text(encoding="utf-8")

    if MARK in s:
        print("Уже применено, ничего не меняю.")
        return

    if s.count(TILE_ANCHOR) != 1:
        fail("не найден список плиток приложений (qTiles). Проверьте строку с 'tokens','quikid'].")
    if s.count(PROFILE_ANCHOR) != 1:
        fail("не найден блок баланса в профиле. Проверьте строку с «Баланс:».")
    if s.count("</body>") != 1:
        fail("в index.html должен быть ровно один </body>.")

    s = s.replace(TILE_ANCHOR, TILE_CODE)
    s = s.replace(PROFILE_ANCHOR, BETA_SECTION + PROFILE_ANCHOR)
    s = s.replace("</body>", "<script src=\"beta.js\"></script>\n</body>")

    backup = PATH.with_suffix(".html.bak")
    backup.write_text(PATH.read_text(encoding="utf-8"), encoding="utf-8")
    PATH.write_text(s, encoding="utf-8")
    print("Готово. Резервная копия:", backup)


if __name__ == "__main__":
    main()
