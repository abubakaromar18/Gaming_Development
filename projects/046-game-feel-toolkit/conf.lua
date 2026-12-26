function love.conf(t)
  t.identity = "game-feel-toolkit"
  t.version = "11.5"
  t.window.title = "Game Feel Toolkit: shake, squash, flash, knockback"
  t.window.width = 960
  t.window.height = 540
  t.window.resizable = true
  t.window.minwidth = 480
  t.window.minheight = 270
  t.window.msaa = 4
  t.modules.audio = false
  t.modules.sound = false
  t.modules.physics = false
  t.modules.joystick = false
end
