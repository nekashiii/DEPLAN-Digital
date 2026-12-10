"""
Geografia das 32 subprefeituras de São Paulo (dado público, polígonos simplificados).

- `subprefeitura_do_ponto(lat, lon)`: point-in-polygon (ray casting) + tolerância de ~300 m
  para as frestas entre polígonos simplificados.
- `ponto_aleatorio_em(sub, rng)`: sorteia um ponto dentro de uma subprefeitura
  (usado pelo gerador de dados fictícios e pelo geocodificador simulado).
"""
from __future__ import annotations

import base64
import csv
import json
import re
import unicodedata
import zlib
from functools import lru_cache
from pathlib import Path

_GEO_B64 = 'eNqFfdmyHclx5K+06Vkty32Zt9tNiISsN6EbfBBNXzI2/z6RF+XhflBRwIMoMJg3T1YuER77//23f3785e2HPz59/tuH3/768G//51//+tePbfxHL2WPf/+x1P8Yua79v/9+UXcrd2rNBdQ2q1NLbqDm7tTWN6htgmr/XF+oaXFsG6tf1D6WU1e55k22ClB7aj52Zae2Wq9fS4NjZ7/G5sIZZk/X2JSTr2Hu6yv63l2omCHxI3a7ltDX2KTOMi5q7qSO2kBtzalpZlD3ILWviNpiaouoJZx3YmVp+aetnfEVOftGrrkxtPkEq+drCXOUTepFazIyj3pRa+KO71owtm/Z22uxsy+OnT7vkBnGxgxz+K+NWXwT8uKp74lv2Lwhs+AbendqS75eOfXafYbSFu85dnF2X0Id9dqwPVrx52NXC1eMP1bGwoWuxW9I6Q1jW/EbUuzZYez2JeD52aor/z7h+eXEFbw+6//933//tz/f/vj9jw+//vTGx1/bvLZ1tdT4zOe1KavK78yC+9L5dEvO2KrGh5fHwDWa2b8014qxY/o35YQru7PfjTSu5dvl5cKEWod/aqoJL9fOyKkFj2mPgoW1vTbGzpSdOjlDJ7VXp7bu1NFw4NvfQrvuC2+sjRvVOcfguDbA//ywbFV+2LtvoYKl1elE3EKboPgExoecVfrOttUxQ+IptNU2Z+BY8DRloDZvmk7dHAsmnnvnDHVCOMzaSL341DAOLL+GO1vq3veVlcrDWS4cSlmcYeGFlZa5kSktUCf3rFxv1KiVx1sbqN0fuR369hm43g2WYlQ9H/+I5QwhpVIDarn/ll1n7PnhF/4e7PHge0msuDeZ4jjP7jvO57TwWXnw6ZWEC5KNYfDxDhxve2Qd32EzAUMyroKbX7/H5mKWGLPPhcNNKZNZVWfAi18Ws+VaIHHs+pCvvzLBwyr/89OHv3/+8OfHtx9/+vT2pwGn3/72kWxzrL0uRmYCBusz3jQvfmFvG98yU4fkSstPaaZrqN0sxwozp+u1nVeenZrTl09pa/rGz7SuC2EoSaft17yT3GFmCLlmgnaRuq4ZTCjLGi4EYQCPE+RL/reZRwsmSInLLdfZtbHlGy4w2MbMnKBeL7sNAseZ+7ioxqO52nphmNZHktVeF7gdxHrb3E7INdO4PqHLYu0FXtRG1i2zttrq/cOacen7JtTtQsJO5+IXRuWqfCS58Uz1EjLGbSoXW1O5qNwYkwLXAkrh3yfsYSl+/YeJpuu7jAnJBe3XCgohm53S3hjrAs2u+AXZWunOSYfx4uu7CsWnPWFfQ56coU/MkJpQr0fc8na+Pea+OGHLlF9jThxk7oljsQt5J/8Iw4o+LZdLajFZ59SGgzQWX52aF7ZhLC4h4eYXXlwDN9d7KnuTaPwcVL9LBgLw9iq1gjHweKuJcydObK6xtMzfwoM0ecWxtnkXdfgVs9Ve2opdO3+9NhYXr+kuZNzmwqHTJAKo/tCNOgpeSePYDmpPHAo9zB4kL97sFzduvb9QLyJ51TDoAPZB1GMrwF2y/Qw+d8httHdy52tnBlBH56Hjx8iw7S7ma12ruqCye3vh3GZPe9zv+C7cBJPAzt1dLbFLtS7hY2Kx8529iJIjfH5++/Pth39++PS3Dz/+/PbzP37/8PHTx9/+IeLn4V2MVUB1pmGb3PEwhpxzx27kyY0rOBB7Ctzk3DDtJoMxDrMxtvFaAxEZdfGu2oLxCjtnqE5tg2PzwnuzLXVqKmAlw+HT6M6L7BxJ7Hjcruoa28NqK7VauwYQtzUNjoWNo9XCn8rghrULteDvJ/+8defnzbe2Y1F1c79NzawQM66h2AS4k60tWSu+oA1OUJq/yyGrwhO0C7zuH9uEO/W8/Q3vdZ/XMJtT7e9cAnNrD6TAe3VZecbiFXO/2yAyoEDoDg1MwnLavYE46pSxyeENGW831opXXHNEJd/sveEZZ7k0UFJMBQmOd02epIu6XRO3ZuEq7kaZ1HoFdcjY2vHgM5mp6TADzIFfZiz/0mHtgk7Zm0s9N0ghVJhz0qJEgKnLiBQpth5wIuFl3a1EhkPL7SDsnFzlPtexgbrl7kONzoNXd84Lz9kjEuqG4SUT6w5b+cQaKBNiuP3AT2PeG/PpkKfH/D+UFLFMieVPLKtiuRbLwFBcxpL1QQpHAjuW7TEOiCDDA7p4QCIRanlAODEaCoFTjLFiPBZBtxjlPSDCGD3GSDNGpSGAfZXpX+x1v/319tvbj399/vnzp8///EgAUHrH4xFmAcHV8+rj228yfr8Pb/2BL8Q8JGQ3EWd64GIxx3vgjiEnjbluzKEjZh6y/QcJEUuTWPLEUiqUaE/SL5SUoVSNBfBs0MJz7fehnRr7AwZ4wAuKLfZ3cEiMWUJ4I0hIdiFGTQRY7pF5wmIRaiPoE0TdYQe3o1v1O7Cx4anXROB6fFjB2LS7Y1Re8ol5y85+Zsb7wISma/2GnZ23LXdhjdq7jyVCM6YK6uJXGFMFI1y8jrVVZ69OK/4NnYdTcZvrpIiqbkqo0y2HRoWQExOJTTAoTfwiVNjQWus0D9SVcOaTm8sJhL9XwxBu5+HCnO3b6Td+bYGlaWb5MtqfyODtVDHDlr1N2V/U9rFlTlBpQB0FpqZBg90oIQDIGxd38J1m1+/sSU9SgTbsBzi253H/sdzw9nS12Y9y8KHny4htf5+5rAQmalDB98s0Kiy2uDfAgEtzKrlKKhMoqFJqJLfN2XV3E649ZIzlVbDN9x2nU6bvAsXTQN26+UiNSteSocnmZssl3lAQaVteHdsw6aboBjGvhc1J//GqA7BvZbpeMzZncRtM5KYO4Fk5dl1OMxOY1BLTwEeIUXjkjEu6C0V1dg1+c2UjA/eZnCRytCvi8LkJ1WWqyOqSL/eF/Q2PuGTgjSY3bzt18gEb0gGyWIRSrzDmQJ7/evv5HfF8+vDrh19/kigF+zTsI51L3QQ4TONt01ecIdZn4e5OqBZ2llU803gShuu+c5YP5x7fkfA6hTcvvqUPNzq+/dFLiV/V0wuMX2v4smMuEDOMkLXEXCjmWDF3izlhxDRj/hqz4pBrxxz+QRrEkiOWMrFEepBeoaBzSakCfK475jIMCXQl6s2DWI5FeCjtY2AQQYgYbOTuVNmYnNzWx68t4o7gh5UBgFYKYZ9dwAYqf61kLEytkKbIwuY5uAnFD932qAq13V0XeYFXZPoUx/k7t4/yjrvRdBKqm743MVTeU62cVl6ZW3NlYcadXXecpDb/CAYgvAdjXdQs1ArkmBkyY0IGXqScKAxywXqNwZBXIIShGWsjFQFYxhqpCqVxyQhjyRQ9CZpq3aNzBmDlQyUfhEppV1cQw9qYlx6yM0O+qEnEarqsR9VAscRwXUtYgz7uDRddXd1NnH2ty0xk4HSTxbfLpGRvTuUJljunxE/lSygaI2aw1koTY/kRR06Ni8rVzo4vm3XdxZ/pNw6WTbXzH+tuq+rH4HabdsBYVmdmBNZIl/w0HsXYG7tv11jTXxhr1S8Th1HdTNM7Lo7p7c7y+gmzuaiDAUQNm9BpbzN9EOfb5yC1cCwD0RoU6zrE0z9wDiYiGEEAx6xJfcZ1wZN+GDWHros/1+NideruvmEMIjPlE1RKPwZAmkpKGGJKfMHFc+FlG4aT3GVKUOPFWupePN4EBTgl3jDb0esBJ4nGMzg48IB5DifE7qJubq69E7CWxJM88u+ilsWxGdAiN1lZc+rk6zGZ5Nw4k7ih1RbumEkEDK0M5ThIJ6C2efMe2VCYB0128Mdc+AxCvHO14fxpHAoLtp0Yb+NAjNuxGWyuAKKuStDqsWVcEjjz4g0ENRoiIpob87qkx0LCj4C12x5B468tyAMJdejTL4Nd40Kqh0UsxiAN9wQOIgY7SkeqNCDbZQDym5PLzdjzKVv+CtcPtH8PP/717dPHtx/f//n3zx9/+ceHT78KyI9hdwzRH+B8CP1jNeFBpXAhv7ZcVzcQbwH5hh6ghO3JR7cReJiaPMXtJszJ6MnuqllOSZ+t+0YY1erxtnkLM8ALP7FcHLsw1vBNv13CE1zKLUuXma4XYVPzOgkjFtGyE6bdEl3cMXTRNpPKteW6AgIKowqCGmvcrNmxxhhrl6EiGuussX77pAuHenOsY4f6eKi7x3r+k00gtB989VDO8/rjg4YImPbgdmXRVQ30QFddg8GNA3rtaonRjS4lxOLNQMi2emW0bvVVdkYiJqj3bS2yt+TyQL6zmRYFBx0jzOzXsN49JFq34YluCmGjdngZhsbbFvcykPHa7uyA6jfGwKysF/HJtnn+agw9uvuDqCWJo5Ih4qbEwqkpcZoMnM6CkXLxR07wl8aF8wxBMd4WERj9aCu38FWbn7u7Ntw9hcjrhNDiOffJINwB9lUGg2VX9V/rhaHEBU4g09U8Qtq2Bhylu5PATj3fuY8xb7wxA9kc28AsDdMVzoAsAoZDy9+TKxoV3MfUOv493AGG4hnlPU3bv6g9cQXu3uqVb2IBVPbeGHtdrqtrQ2VzG66CYVleUvhVbazEHPtl6iIFUsc3LAqXtMC/7Lry1mREqttT9JubYXiwH6MQz4AXtjAmFhhjvXahU2fuhoGu5Tb6L21DLhx/HDRMmcBDa4Q9hlux45KJ0Tr2torq1TZmPZ4Bl2QV8s1QIAVkczmyCXs6eIhKlycJ2df99fQjIq/nV6hW2oKdAwwR3QnSYRJUHMno/ksSKV62KD7wqyY+nn74LqhL9AOO5fE0KF+HqXJe/zSGUNjQgdjkxB1zVmx8iyvIznQbNW47VcYm8ypMoPCdiIvqgId7i53TdF+PtsgyAzxvS3BRRdbUiXmWQG34Lw0SUCcry8XMLdD7mMF4HTPUoVeqy65OlS51l3OUBaW7nMvyzlZzWctcFzfPzc5jyB6e3biA7GEopoST6iHXVXIDYHqZmT+VVnHQW0RCMZCbR5NT9+CUKbP6WqlLpQ1H6ZSkPCIIBq6/Q1oPO98iZRWDHJRy8P4vH3/73RSBv94+vf3P//z+Hcji0TxTAMBao3+94caxAfJNkRWpg3jCucjHx/brkUmdMDyuymyZmWGHM2rmBLCtLaYcmQaFL1gElzbW7yc1CvsxBO6IRnF0sOvXNve8MWJk7yRrWNAzEjNVTAMCT5D1muYEGNQWv23ldeM1D4I6FuoPACAGCzGwiEFICFhicBPhoBgyxejqAYiFoC0GeA9gMAaOMciMAGkMXp+AbgyKYwAdge0YmD+B+Ajwx8rBkyIRKR2xghIxkj/fjId8/PvnD784AxEkl6fH+Dxd8vhBhI8nfmgPjzJ8wA+PPWQMT0wkYjgxcwr5WMzyjgfvlkXUhnu3dNrubpVFPd3UZfjtjoka1IrozraSGxWaIQAwY3rNDhaHoKJdqtVBoco1+LWbjHZstUFznsPdW830CRcS1Bdq9rFzc7kOeeZg/qXhXKcWEoF4JllQmfCPzcIM0FJcKtJseHxHkFPNkZhhLsRLTklRFKrO4KBrSjZi7sPn5S31FehvNeINdwXYSBf3xY3YLReHIUyAbxmei0N1InIcTyDTFqojFv+uND1wtvCVcKh+QHJw07m1xg+xWO5A8vhUg1ykLj8buTNCHWSXJjXcwElekTysyu7BFCqGcmtT686/HCDaULebbh5jgnJl76nIEuBzW5mvwTj9viFXowLMLUlQ9oWtUbgw98Au4XfJI52ZWfjuqcOsLulNu4ZFeA0/87rdrr2YbmFaX/LX7yDRVHKnFmdsdXncq3CV4wVxruLas43F3sxZZKw/dB6wUZndOLmGgS+erXOsxx5MZuce3dTxrz8Io9Zo3hbYqOvy2GrB8KaKu22dmpRRfQbG3tZFybf89te5IKn9nRkNMt3mlz1vfhk2z6eD6xsMInUiXnNXuXhUBqswZxzllqTu6qiC+fbVw0228KqyPUi/DnLRBZ/53uTjpuHfzenHPQP5vYuMheqbxxY+PgHlljLyerM6n6EwITT5iAzEdQwiXIKbGwTPIk/bhjJZ/dyaO3g2UQA42/m9ze0KCqkbPKoHJvs3NCQKmIpJlnu8ScC+5Lm2COxCdf/eEer7Bn4NYDok7jy1UWHpt/0YxEHuwhhFMJOPpfneZIDPu3nus7m7Y4sF7hXNHdD38a+3j7/+8Mfb518+/vkXjd1Pp/ZwwMFd0Huz5IqtG9a3S9rcKUD+7FSxkz3c8vhFhG8nfGXhiwwf78M7j3mCsfd55x/TE+fI3afDok0WOmC2sg3gAoYnqYuByW6fY+TlO3BsRv76fbeMOurNxVZH90OolWsYHk5YKB6mX46c/YbXiYimYzt1djt7dccbBeJEKQGeQp1w49u7SZy1FVcl/eVVlPzQZ2OcHU/XVDCRI3y6uUTUPUUagqkkkTlUfHPmry3351FztpswfIZBme4aaskiHbqPVeqAWbEwWOWAf3+PXeSLEymm96QBQZaw8rjzwITwuhMXQXw3cBcKk8MMtyKRrDRBmMsZeaWXKW9n5Im6VUG6v32wSC5ndpvQ+cTrO6ehqpHgxDA2PB8kzMXW/vvzh0/C0B68IrF+G3PPkNPGXPmBg4fcPpYMsRSJJc6TdAolWSz1YgkZStNY8tbG2yFSmj5r+bWyYTSqfOmtwK7YDzNyakX5rYOMORYGNfsnqc6tyCpOGMiGy2YIFfWY7CR464Z7jWbncicOaLCqly0M9rTRRGPzFCyD0Pw0VNo4gUacATUx7Mfk6Sy8/8nsQVMv4dCfrB1h1OklvHhAxv1QgIvxI6aM4oCMKNTkVaWo0tv1RF0qpq2fWMprXpN9FMnJizcVOcyCK7nlg71w22YRkGMTQFUpZmcjs8tGbpo1Mj5B7SLVf5/ZRyb84dR7mcDtpbKqCgPVrl2sLciE3ZlO0OYOxM3IZXsmPrSKEecyxhl1yftNXADfr8dK2MbSOFS4B1W4BbawkVueiCFQyW7sv2ACuR1K5cJGgjTbcmdOISgv+UPQmsHcNgsf2djhaxD2CGOHUcWkV5eP5ZYZFWM7mdCYCLHRzaE7e7NGy7GMoezQJtOkRX0xG+/o5yh0N6QUWcJtkGp/rIFlVKkbltsIqNBbu+mUYlEffJO0whbcXdOH6fpBzN5LwT/avmcSlxQszH0sjW6Ag3YMsTAvoG97h/07zuvY0R06xWMHeuRrj93yJ5l13Fn0MWLf3f0PoQFRFMF0XtyrUOPghDiQIQ56iAMkolCKOOjiFYocvPL3z28f3357+/PDn6KCxcpwrDgnLP+VGsGlGFrFKCwEbDG4ewCCIWiMAWZyDlKWIN8IuD6B3BAPx9A5htkxJA/hewz1H9SCWIUY1RHaFtUEbjLZyDPDuMUU2hrArsqUL0aWfa+MXK7GESuog2Obr5eOtooAciM6DzMiFP3K8PyT6ILbLCqiyVIPSBEjpj+yVLiP4Pr28vhhXnC0sR6sTQAkpoqy6+Qn4EW0K8j644/iunAZ+stqmzOgUmS5mIFx5SduHDNMKr8eRHnqxQZERwuGnp0310z7o8eoDALak6MLKnnVsXZihj6mWEaBUsfiDIBsg6XQbAm4jWOLSoz48X4Ku/EgcBtn5h3dCG+wsWIERfCu7YwcRHXsyx/bXtbAfoxUaKMziQ8iA0kNcY2kFsHv5NrYKAQWJrYwA+s/tuxa3qij32HyYBy+MbfsY0lr/ltNQD1irkYTa1h1rYDGKBP+OAZW3njSNmLNJNZiYo0nVI5iPepB5wr1s1CX+0p2HRH3y9sfVMdnR+FJe52sMnhyfRw0eJXAU8QZVH+HE5a8k8LSORTnb6/EC/oNRweVpTk4QaVOZkRgGeF8pp4FMRnHqdBu4ub4yfDpzAqa1K/99GZb20W5s+nplTNNseJPIUrJqIvbVbEAU9S5WGRGGbQrnGHix6Q8yalZNm+FhOQYJGZvnpxYUGUTgc4z97Dk7RWHFg+h3OM8DIwlROGtQmorHrFX5RinFydZcmJuU6YX/oQ2YV5a/fi5pxoIP3cid5X2UMPjHlE+5BhRefRkjPjC7F7CKMx0pxP3hSWUznmT12hhbtY8sX4IS+GWVcfFUvvF/nePwk+OgE0UeZwl3/cs1S21UvWyOFq0xbDw52JMJo8iuTFBgmviuqwPpabislRxCauH0joN3FdqYRp7dMMb05C7ux0EUtnr9fgrKYFjVMCkLOWQXDgeKzUL7jm3GVLSqbmOIwWoyMOkmBHyVBV32NZsqkOV9baKRwg7DecoeULDECh+X5JfNzK2OosCG4ZqDr2YPbu3/1SW+qkN70xgml0EhhhvqcraiPN4aVzzklTBmVFm5tSbkWsXjfW0GFPyeG8dGdfp0GkWMvLJm2+IDsfAlE17UfMuSaoDY5Mkk1THeVkmqP2mUs4K948xDTKm5uHfPqetH7dgsQpuG9CcWLP/eMKdSGp3LNSZjXfqUUIB74uc5lXEvod4MTPs4anFFa/C4ljG1LrHkTOj24FdlYK4ZXl8O7WiUVBy59xU5pp7mGBrvOtlyF0v91+TKg2uZZh+zWwid12KNeEkSG9gSyZ/G08DspNKnMmRzpCM8OLE1aX+CxjWzEJtDm8Ls7GFWrvUY8CVYkyw6X0AJ1MKF3mA3ZRKUdmv5AnWY3kBty2vIXWLqreiqFLjCBxDbFM2dnnLh6BKklF5Dsfsje9dUsfSsbCwsoF8+36yollvbjmVRUofeGnIdkMOHTLzB74fy4hQnsSy50FOhSLt9UmeF/vr77///PadKnXZdeW8U/52YmCq625yOAma+WY+CrMQHxIWw9zGOA1y+E/R0PaUZxLnpIT5Kwa9PNdFuuC4LK0EqPZrrrNM6YLjZtdO94atARegS/2CTo4vRtNRnBuR80hHFYbQHcW73nS0U1MXS5A08lOfDRrhkiQc6L9DMloRt9nJ00/lALzkRhtx3NLFXtzdpn34Fd73ZjZD3EDmodmMI42p3WqiHjZxv5uwM07cQydstxN25om7+Dx0/Il6ET2IlVACxbIqFmuxCIzFZSxaYzH8ILK/rhn19unjz2+//e3zP99+/M/fP/36+59vP/789unTm6SWxG+oIRz55b01d7VUetkfctbi/LY4FS5Kmovz6+JcvOwGTcFt73oOzDJc7YOjhTazKsH1bn+1eyndcxD0MidLHiSELtprYN2H5KBgSWeP1OCPX4OpcHFfn7AF0EO3IH/Hi3HhD12I4o5FcXejh05IYSOouGlU3GAqZnIRO4w55wOXjTlyyLxDPh/LBMqwLnfhQda8vilPynj768NncQzFfvhM57p4ZRkLYPKx3wLT7SzETApbjAk6Ouc80trAMj2iHpU90pTYZTbKybRMb+yhYd0qvpqJ7kis0dZSGuhBlOiHSohjty2kJ8/gRb13PEr4tpeORx7idwpMcF7vNiQJEaboooXQ1pgotCuq7HvXMsyFtvmZ25svKHmAMSOlvP1YZRehluF4NPwpiQNoTWQaeJYYkGva8wu3KJKju/kSSkYfpFNTmVQ0F2oaJAyldjCA+xiRG4ZOMS2jTZWdCX9s4hNYQ4gBoPa5EuyR576PrcCqozG71aiXbHz5XlssxhKRM7BzNAnsbKgx8jL25Kbg03hvGnzmo0n3qw7kY/soIVut+np5ah2SeDRWRDfeiT5VlRm2xt7xa3XRnj8Qx3HK5THPiFeP+WINddpehk4k6R4q3dgXkD/aW70TkxDH9LtPr/2c3tZLU0a935jwheVnpu/soTdZ3Mcs7nkW90d76KUW9l2Le7SFXd7ijnBx87i4z1zck+6hf929z13YDy/unRf32Yt68sX9+556/cV9ASdhxZ7fwSUxhnFstL4LjO4g6nwYEMFiksKuRA8Mf3iIz4ljecK4n4WKZfZh5EAP8URh7NGcQCCbUTsndQxUlvZ8iHR6iIqKI6jiaKs4MushiiuM+Aqjw+JIsoeoszhCLQxmC+Pe4hi5h3i6OPYuDNMLI/ri6L84UDAMKYyjD+NIxTCoMYp+DOMk45jKOPwyjNT8Ck2+R0//8fHT229/F7tTbGOMzZGh5TI2csYG0dh4GhpaQ5vsg/k2MvWyRJS95TS+2aJ4wUx6KveybhTqTwza045mA+FaXswVENlMGLRp0XFSUE53IG0PQ5oOZ8BCJj26mW5Ips1B+xcQ6LKuje06VNYVBz8bnTVPTv3ii9hlKJJXDL80DkWdmSFVwRCTfjpNaQ3Xaw+Nq9/ryA5bNysKFwhh473iHRiYN0s1bQQxGogTtwUK/J02Kyz/j3odR7eTyruYYEoxXNQmsB/dYgNHM87T15r2cugoXYzoyBF92fCasw+V2r++LmnTRfi5t9ZaBjZnSr9SJ19TQfTbaNRgbb8GVQn+mDc/FVBq66rrBmAPPlxf33ubwDu9MhHLlrCB6DoLWbvdyq7PlgLozqWlVZexZkhcZqnaZYJ4b/VW+dfeVRm3y6jS/Sum9lpQ8Tdhfmy2YhCR7U/cFTel/nLoCHlwmjw4WEJnTOi4iZ08Dx8bb0y0heFmxwdTlvd9J/p9OvD4csg9qlIcG3pMYekN9qx5GduQe380GVIRv3EKq0q/NOg3Vdv8II3CxvKLO8oZHztA+borytmQcuuWdKQf+yKhQJQ2CDaQh2cuTX9POdR2005sLJioWGROU0EAgaSdGyHH5SwHCtbbDelBX7P3C31u/k+f/zqtkb4boBV7mkOvdOzBjp3djDaXKILAgR572mOnfOy/j339UVhAYnxfSgxt6Ih8kVjCs/eAQolG+D0WU3kWm8MON8JSXm5v2kx72ml0AG1aO+zix47nb7OXrt8rWvpOp0mMrdJht9Mix/7HGR12j3uTIUQZNz5TVzlBSN66evAgvM92JpMwLR4WEPscn6GiHoF9BeM+GsKjXsYeaxReEsNBmou2l7HT23IPuUvbWdIsEquH3UnMfprsLJ5Yb9hmgNVIWnAffj5vLbhnz67okwXPjkI2BhuaRKpNZ6z8ClGXhFgcqsvtt5e/gmmRMGaXl/FrAzUYjcoLNZGe9jJ2utEmFTa+nig0bx/MkD9bGgAzg5qNukFlLO2cKLF3IKZvzoRif9pp+EYuONqHBEN6BPVI9DacXl9+auwQvZP/GDNDjt8Rp8beVHN7N3V2XjdNwGEK69icaG0/dvLBjVLXat+xJ7o4A38MoV92/j7DStnNUUodbk1i57+Vls9AF49ReT7OYFdy25X0eTcA5s6BJkRoudTJXKHaLLVtv+SGFBo8bKT3g9cvQGUn43nyBcCb6kxaxt7GDanYOSDoQ9xGp8e1j5VjdFcvg3Vt5dOxkt/bNVO/YbAjKpFq1dhafbkGyuo0c6GN7gmP36Q2z9VafDpejnPSqjBdStpQ/67pJqbJDA6jFndykRVPD6yViHN7/1D2jxLiVHTyMyrvov3duoWcM09qZInBra5w02NuEzSPa1vCrhbcZHNLdDAdYnzofXukT2/tGyFsf3z87R8fPn76nf6wWEqGAtVkrwPeSdXNODtupwjkSHjbb8FkNRm4Y5fIPZJs0TLPc/cddLGXiqew1PXtaMXiNq/KVJM4NDIDl9UhAt1vUWWXjYfgzIdAzoHg6sq8llML3330BMFhMOlT4GkUoxqHs8aRr0GIbBxMG4eQxeFmsaIXY+gQbj8g8xjFu/6bpWPScl9pYWEs7wFuUpYBa7smqCIsh3oEvDtgCESXG6mS3NrXd/OlT/qvf/z+wy8f7T/5vjbc0ifsO1PYwRi1JXthI6zblsdEBVTlO9iX3L8AXyzWSDAJiG1ZTGlZyYlMMjkG92sDVhWxhE4NBpGaCuECapZpsVlTFws0NGnjOtRrgilC3J1ws5D7b9S+Gqd0IanAhEMe43ZPonFLztDcIkeD2PQstcFkUiOOu0XOqACrfYgIBLjokj+xAXYb7RjTcxsPZ3fioqWycyha0Rvq4hcsFPo3KrWRBYamnkyTx+60nC9yEQp8F2E3geNNqxBQCk8ia/rN02QG3n1C8zH9KbAPLMXayPSmMmVlsK+T4fURaB2eMmOsPom67F5L+hxsAf7yCafmyeC8eS2pWhurHvPb2syD5hNrSQU390WjCrWvWFN70OpCDTDWFmPNMtZCHzTWWLtFP9z3rnbUmmF6zkvU+QIFI4vy9KR3T/dXk12cWrbg2FQbDKPiAaUqSTpu1meoxeksPm9RCp4HZhPwkpyWxghdINHZa2P9PCaHjaYJX8OpLOx5SorA9DwlW2p1tzKT6BbtxvpTJ+nNbdeS6zTc+s1C5EZ1ZwEfqyO90SUlyTXmMWTHPQ/MOKlkkqESuXHdQoW3bOfQvI8mZiF6ssBg5LW/SI6JyLRBxGhsCs9yMmzT/gkHj62GujEqa53CW0T4w6WM2JzmwOZMRlcfheU69SWfttAWyahkT8vjCdZ0WGG3pkIodsoDQBgTwHxppqQsDOVHbHT2Oe2RyOXRl8ew2673sdJjS+bd8mMQU1tUdhSZsIEiPqG/jc3COibnZjABFEAbOkS7Xy3AKwhjk5xEU+4LiO4gmqevnqMgUl+x0XvI/g8//f7xh18/fvr4KzHUuKwb5/avmz43pWzFEXz9ooqhyW5GuaiFLNSUP8ybhthSSkB1VdUYBn9t5esWmajhZ3lJztnEdrsgfGcTE828TAuzDZkWnUPnaY3lu3WRmmxrxpT0iRsx4ecZAj4RGXyqanBKxGJO9lS3a3HtYEtyg+BXPo9XLAgFRAr+PS5f8azUyTfEoIk+se4AsB+BeEeLJhBlWRffmtJh3Gvsz1IVRmNZJRe9bPmi6nfBgmA8dgXrymrigmfmdNVr8gg2qPI2UT/slMTmcmFWPxWJ5R13UFnW8BzYNS/VRMPc/g6XQPlrBUbcYg3zNz8zxyYI8s26KE/PM+QPMSuJWFHMsyL2Rla4WRTlgW0+sNiQHYec+4HJxwIhFB6xoHkQSrEAi4VdLBgjGRqL2wfRHIvxWOSH8CCGEg+wI0QoMZiJgU8MkkI8BfvIMcKNb0O6GP2FODGElDH8LB1qQ2ON4Jm3B5AM3tyScTonaV7sVB59wfMt7v6crD5ka/ALIkpo6W3dRW5BWDDDAo12BX0fixXhdnEOlsmFC1Kc7GsI+YuLplKzUC+l7JSFL/expntTyUkD4oH9N6fh7ebyhQ5HlPM+8onnC+lGNt4QP/JC7egmYJOSrYzsomgOUWKvTTSpRa1wwBE+Gw369vwxVvpXH4wB6CEOm1fs8p6V8PvPv3/6RBOR8SaItiS2N1QyMaHAbKOBRL3TPHOQWiFraAw7JiDIJTYlHwiuO0ZPn7YjjfyolaROoAM563HqlEEQs0t2R5EWldnjlAQGlmCGcEMhieMAlEgEwLktYQ/9Mi6fcuMMy6m4A0ubqCNw8XjDioz9cgCHT0o62SVwVkmS4YsSowYBm0SaXENrYpIZuoovZi6dUP0JIluze9zFqhQsJxLiyyes4xq9JcEuWgVOEbp8HzqWD2UNrzEBPY1K47IBXR/LjtPH2HdR2elmoDvJapLTfUr/X9TFhu0LBaXW4bhOHZckNioDNxaS517HokPC6tIDfSFO+ji2OHZfRpdld22KT6Jg7KDJFkai1eicO4AFX0Gsd3AQ1ispgHtihkrzqL2HC1qvrHb+y0a0pFytfcIlHFdiF2ijXnJ/JRqkMhLAjneXRhvwroNobjabKfVPMgxEx0O1xKmxQRUp1sGkBqPYj8OsYKyEKTQwv8FndqRNBZXGuuJ8ZYixzn0wp4qQSDxg7sEgnllQz+0wgCrrvYiM7JEldDFOImz0gA1+74xoULpUcyzdOXVesjPdWT21wQdpFUq2WAp+T2K+SNdYEsdSO5bwERaIUUOMMASNrPYd5AL7/YlW/jYgys0jRJkQZZ8D++yJSeMjg2FjTgkHWrDELmEKyy28W3jjV2L23WPz8W9vf/vwg/3fr2+fKJBn8aywRlk0EAVwjIMSvAbqEoGMyPpxWlTTFwYEOeiIsccJtWFIt+AOyambcH7Dt4bVgDpKoZ1AW1KzY/ZJx2wjkme9F5MwQMyDjchcIttVoOPMOwPYVaD7sLn9Xa7NySbzEGL6JA1fYQaWmTvBn/i1GlTMEMfRyQnDtFKConIJdXICtFgzKqWRvVRQe5Jk8OK+K16bmhBbI2rdmQFrkC7T1R0OS2o41epaGauuGtVVS0kyd9VjyfFUlOuzK8gA7YrS56Y0a3w1fmxnuu4r0kLsfIuGbcNwwGRt2TLR8M9Yt9VpjDf8I5slNBk6bi9NqG5USZrCv8CvpBxJgXtksoaSEUe+mUlOThxeNa9NgbPu1Efkb2ETTnCBxOZ2h9SZcbwIKVU+elw4HVSJDh4LdiFWkD+KNPhzKRKiXd2ylOUjMqhDI8od1w+JSUdJSHtpY9xifo+WuW8R1bb1vAsLmkWRzWlAtO/+pltRlSOw6ndUgFhdCFWLWA15UFlC7SZUhEKdKVavFlTLsVn31EMjjnltsDIbfPWTYH/hyFR8jukGp81Ok6dUD6jChCZXULaofTBTbEbt2ec6YxFGOAE4jCpVd5Blsljh7lgRYDVLEkaR3AUvQnVsz/yoMhTvXxM/bBuc7xPA45WcU+LZ1CDJZCIt7EUcGaOFoGQCzymF50KV+7USzqGzbyN1m3E65zLC5EWuv0dEvX368MvXMVGhv+FBvY9NAbHZIDYxhOaI2HQRmzkCe0hsOIlhawxxH+BwDJ0jkB2i8Ri4hxj/QR0IVYcHNSNWSUL1JVZ1YrUoVKFidetBNQu1uFDfC1XDhEoEpkWW9h2Ns0LFPg0ZhdqhyOZvK71PCnKsTMeKd6iko4Driz7/oPvHdoLYphDbH2JbRWzXCE0g0Pxbp2lmooXgMaHUb5tbYtNMbMaJTT6hdSg2JMVGp9hAFZqykO9rH9a+zvJbkgvnONjkqWQUNpy3SJBScTBd07DA69dgySKDVNisofmPMM8NzZVErv2yvZTcrIv/rClCP19waEmJbSNODK1SF274WKlNleGGOFTm8qIGlO31yDewuKSXhc17SbFl4lk+7VJIlgRzM+FzSXGik3p+7e5mnRgC1nUqr9+/bTfJMkZYvinKS1Lfrmt7MmUlPfXS57eExNsFvl7/TktymtEz0lQPyTREId6dG1XZBESzJSbp5G81UHmYMnZJNb7LeLCzfEQC3NyF0WwmFa7D3IXtMG3aBipzkpmPa6gsS670hYmMKtcBBVl2GZJt7dugmXZog3Am4J6jp+fWRLt8XQYjNjn2SyAaHthywNfrPYUmOBZ9iY1KsJXLxAxTEr4RKniCIbk3E7tb2V71BPMOzFCF2vBrjP87817ETSU9zUue7UYD6DnJDio5W4IpyiRJjWZgQ+uTBnTdR4nBMuol1XdbWqB0OZXyLKPm1+7iEeAMpxTcLZH7lToTqIwbPQGP15Z1qXaZ0Ohid7aOO7cfM2w5TPRc3SdriGMvqbwHM98P9dqHw8I5wwBVfCAyL5GBXGlW4zbiwtBd5ZaliFrwUga7KRpzuUTPifQpNx35lMTmwvbF4LbYFY2aQeVLKQhnMCKvdEmX/W+zMpW9DmyNLUDK9+F4mCTAhPhXIq6NGqhcGz8NL2mwAQuZbP1myjie1AlSoqRd+C0589qdSGtNv/L49hKrSkUtky1x3EYFC5G4BVss2MIWWWsA8fqEzaTMk5E/QV1ic/IZ2FNjVDSv3psRz8OY/bWGLWXOTyuFi6r54Pv9erT/MBWdMrh/qcP1TuVYNCw5sotmhuo/Jpvbh38EW0eMjri1vauo2Oi5btO2u8N1nyKYxHKXNn2WIGXKk48VhR5h7qeskFRwz+0+w0KpNhtL9rhQPdHGZqFeyGsb8CEVjk2j8k0uhDHvUwrq68SIU3iOxF3wEWKO3mgC8jLWkyjs7vHTYLk+eRP1TmQRS6Zb2OcWyT0avrlMSbcdxVGmLHoM+KjBFMko2uV2EKcvi/8aY64TQmZshlJvCT12+8UHsbu/CSnX7leMLpuMRMB9RARruDuVlX6NCmliIoIz1AoqW0KecDR/aQyDycMv9AsVjHhTOaGe+krllzVxC4IP7yIeItRkPI+93NRqfVPv5kFQJWZm53lfQtlcrnjaENf18mm1OA/oEj7fuDeMtHdeLqFpdTnLy/RcVeRAvXxvQ9L7yxXzvtrngtyD0bcY1Gfz97urxCMNv3hs3WRUXF3d3VOVzY+Ha0Bi0uu8/oAl7K7tFtyFjjI1RpWOHs4z6aLuSCs1osS4I37L3tOQDA3s15aA+i+W6MPKC2M6r74qhyrxm1ejkfexEv/1jvDeidJx5ovN4526JG79XeM4VHIrmN/eqdItZQiVQTsFq5VOOPP90h0iyzAj2fRQO+MG55d6Se9URqteRRneP1dSur9kO7yv4Kuk8kOjVXF+qanxTqQf9+on/U7luzmW1/spjOk3fEn+zgYy2iw1Pt2YvrXjzPDDZU1Y29nd7rzZE2O3eK1sLJSQpXmtKPqpwpe9cEwk8EEevQ1UMaMm8MslQbQD8RYmoSgJ+nIZx2Zup1PStYYpLVw8u0NR2+zITjXqkihHx429jVuDm33aeZMKnj2rvCjY2gx5SuOcCaEuIHN29LrdYpE36h7BWCT0Kni1PQMbNUEq78TRd9n3Yxt6FPh7+xv5+1FcB+FQVJDcUpDq2EqhFrDqJ4sybLH02zXF7trPzlsg7BZXu6ErwCspdGWvCmCuy52eYIIasHDYKKhkg3YDQJXWSujHvrtm1cFztrvM2nGhpbCYDmUvxBM4fC22scTTPGkPGEvmOJGttzUKdSHqYzd69e1uY7lt8tdWg5xtcr5HpYCyTefCGk7NXbJkoJ9JKTbGwRsA3OVWecCofMKeI2CSekuIPw6NL9hTWk+JP8a2wwdq/EzqJIxg5PCRMucE+D49/mQoJuiSPQsf6paCxseg5zYef+mG6QHUbWgmFVwsy2JNJ4etjNVpDESBg0gOoVGLj02cF9VTNpMFjYgHlfskFel7dnL8NBt6fYT9gMww3bTHyhQZWchb0g2NiruUE3cBWYGmejp/RrkN1kXUcWsFxFnvC03T+YF8qtSfWWljSanxDOwX3LbpXPE0M8AMxXGk3YMFatZ6H3ALiCV1JfQPWJu1HY3qFlo5r4QWoqYdTt46VDtccpESCj0tFrbVWeUIEnJwlnR4ttXC1k5nPj/MlK3FD0PZ5LV21pojTtVKJBf3WWtOeWNu0o5qmRg130qZLCnqdFLcsbAlX4ZSamuniChpQPAO2XvWpHOY1CVheyVY1CXvdsLKJ2dwkjwwtCivvpSq1SX7ZCKcYWlprZNLBw+XoDiY2dVrNRdMdIZpmlRCKTdHEqumGCeXMkS+BMmvsrHwm0nivefILWmQcSrwwsMlOsZAk8yXsZ5nYuxTxHbFl0n/ChuL2/HSVRJBfqe6Nako6G7UIdTpY6XqCmbVLFYcTpG0Cy/xtKSVjh053I/Ss9murMeQi+XAxbbJgplvYtuoIl5hel/Sxs+E7mVdNqoIXXcJGi/vkoF5EZNU8EFto9OXhal+YGBLWkiyNsS7QBL2A1eySMJyWSqPnCMVNsUTVyKvFI7VRPjE6hKHF06pLjFALbIurIAdps/Fx7RV/n7Dw82oDqP6urLk56IK7SvVt0Z1y422Suev6j2PcWslCvScmaJXecmJKYBies9oo9KI5P2l3xM1b1ltJ4NXEkGrpzTwlSwEwpzQQ0kRLk6VxF0U9JinHPc9wXRJBhyKiJ3CTkKdPsGQO5qdyjiMBe/DqbM5v8pbXZLoBlKj1rA9NsU2W7KhL+l4XhA/qnhWSJEqJQi1WFImwWt5nFzddqv7MZe0PWWO6xSOfzxVF1XTvysDM4bkMS6MbVoP5FJuT6XnLgVBriAQezf7niV8ovM4FkErJ7ya6BxrGGwCYlvSnSrovPivSRGbhdqNh8VxvfBfvo7NLRoL19KhijRDbPpMWtir+LxVxNlCOI0UkTjM4P5tE3mix5JR7782ptTlW1jvUA0ON2ew1igzN4/7XuwyA7E7UidkIr5eg38mDLsnzIeS3qN8uqatZ3xYZST8TP5hRcam7dFOFFwbsa2DqsfZO0yQ5MMSgqhGkiouUKRfAq6G51J/Rf06fe3tt79+/+Ht1zdNYXuqwBpVa40ru8ZVYMOCsXFt2eZlOCTir6OvgKEQOklMdfaeHk16KyLduPYpP+bVcaSUt8zAKimnMpBX85FuhZ4t3NK6x8UOY4LrniJQ+RhO5KGXlpZ8BGxjkwrfJx7SW9dwKLz5o0k2gT0WLIHtRsbMvjCCzoeUiCOREWZJT2scqPkQ1BkHgIaxolFU6WMAahSsGse1RiGwcbjsQ2TtQxBuFLAbBvc+BALHQcNhgHEcjBzHLYcRznEwdBw4HSbXhIk4cdLOQ4LPQzJQnEndvb4+gzU0Q1sK8WjeNnlzXGIoLkfkJdyLiO+nuolBrbiHsnJhBbqwWF1c144PKrPW+VeMWJKc/vr4yf7fb399+H4ztI4q04v1JIyKFhCL5X6NigYcBlzKvXHalJYnGZXC+5TmJhmK2Gl5wXnXYAHJcmvXZWP97p1OuZihSMMOZCR3iQBsBSd86meyZRirVZfGlmELvTRGvX/vYBR4y970e7DaR8vZG+gxsOJUCSv330pI8bHvYvur5LXBhzaK88YfyVl83d6z8uS8ONWbykuF1Wpag7cO8edeTQXBlidXNuo5bJ/B511s3ZictxgVxe9fxmYvx0ofnVHRDEmiLutcfmhsalrtDmEsq56eNXgHlS1rQCHLU8iGVJShNNXR513IVewSi1mXFxldLLFckYujzYyqV2O2N+F3pDrw0z5PNq2PXb3JElDAOk0ut3kFa/ZmrYu9pmgwPbUAvSr15KYDHCTanO0su5eqXjz34m0IKu8NyqmkIlQXE4lqSGV1yBPrxm6GEJa2tZzB6+klubl5Bn0Pu3dDbNoN0RElKyO99Ej0h2ZUCNtc2PIrgeva/cvfbMjYUvca3gw1PIVY8WHU2x7aPz60iozbSsYtKO8Nhv748EkaWs7jVHwf0VS7nMCBTbU1L6LcxBTnr6sN9v+ikbCpTrRg/mzHc3czdLQhPmwv0m0LE3s1OmfZwuq61R1tQ103HTMM3ozjsv2yUacD1rrZ8pvkqyxjZNcMbYkZe2OGxq8w6gVLToUtmeGCd62xKMTxyFy/Zrdk3Nwh742tnIpci1bboqfHaYWzwgNlKN0HnlaeX4iFkWKrwH7ail9CuyrX+zSR2DgBehuY+PQLYtNeCmMr4jzal2nmyL4mK7iG2n32zyr5cugar0pNfuza8MzImmOlwQzMVV92a65fS1u+F70zG9nZMoh0TZCYZnA8mRjK8BGjXm6SJmEStjCc+Qs148SMo2VSLznWku5CdiKdOjydxMyUlRE+VrcUh8/df4zZwXY9qlPFXYY2FVUiNY49t2PeKQ6ri4Eft2lEXVIrbF4hxlULiKHruPHM3b5ynB5VlpNiSkL/5cyzSuDWcUdgC7oUzUfScxVFxQTuxtgmrhpIEP0Ar/h29nCLO3h/fWCnNBfujMQGeYFio0odOQRpvo6FXDnTDjEI+uHOrwsBH2ko1suGWSU0R6hFTKKQwjZWLZ2XbLSxUjUYNlmjzpvx9bT27bfKakaVsoMcy9xzGnVfxyIJrmko0+r+yFq6xws0CaZaxXe8ahW2Wm9Xmd0p9NpPyMAq2ilLs1UJL2ZptgNA7lUhqwQdzxO/huss7rWcQJWAHw8oORdXzGuYtoqQ5VCJ7JmItTnoW2bw5Upw4YTNqS7tCIAgjypVJT1ZrUp0saHkS0wbDhRP3MD3svHZPM2ML2KTeCzEpNYl/U/g9auSlTU9qcrgpQR/8ROkpv5A3IZRJbhwTXwDu3adCCqMnVUq6Fb/Xq6hQxxXDUBrswV7gyynygz+Wbv/lsT7Ga9a94OswPFGZdBU2X4VpOh3QbzQC2MriDSvGr3KH5ObX5JLInnUGWF8LclBZIpTpsQzYrglqb2eE/CLFEgwtc+Zq1RG9KhnE/R0QqV1bYMB1y6NEIChCoNHZGUmhSU+eYPKBqYnYxa4hKrPAZAYK7GXpTUgG8muLU5kG9dTH7TcoJFRsZH2A/OW4NtYK8Ow9SWQzwTSyWnxy+QyNKcy2q4gWbQVWYGD78I0Q0Y924+xhGuF18ogG7lYXQ76hOk2pMW3IsnPB22CKhHO1XdMPqLBM2xUOrINiS9fr740rFdkREN4z+lxPqQOI+DslPhmfJmoIA3RJgKHbegVFdKqNKjxspWnPbn0ULloUvwP8QytSgemU1TyBtxPXXyA9CkBhw5F5Xp5dOPpjy7FAfABTe6n6VPQSbQRFeIYTVORmqL+/rt0a5ooJCnvxuuMGk0EX9/QzMTZ5CxBtcBXNfIomv/19tPbf39++6TdHCMnS8NnsjvRUwfBuNtg2JmwsjWs9MiMGx7GTTbDhpwPzTvjRp9xU9C4gWjUazTsSvrQwDRudhp2Sy1ucTl1F7/ZhFX7tdLHU7P349BaSXEFJSSYvZRgiqs1hZWd4ipQDxWj4upSYSGquGZVWN8qroX1UDcrrrEV1+MKa3fFdb4eaoLF9cOiUmMGBoq3FZnfduLFDr8H52DoR4xdjqF7MnZlPrg9Yxdp7E4NXa9PbtrIpRu7f1+Z2Je+WJ8+/vX5p7cf/8u43d8/v33XuhZz0JDXhmw5YuAhq4/FwoMIicVNLJpiKRYKvFg4xoI0kLihaI7F+IPEj8FBBCNiwBGCkxjIxKAnBkgxmELU6nE11W+DtIqUfrXMURkxKhGw1+55+bUYKMag8gGVxgg2RrshMI4xdIy3Q2geo3i3Gijij7WDB00i1DqSr5aWogddxi9unuL3RVazzcoIwlS5M6197ThuRcJRU3Ujb+43R3mrEs6apr88eY8JPX5oCRV97jT5FUe7W6mH6n5gHuLjRh0rO4ykKbMXS9JOPs67GAhvk+LSGnzRhFcY5QdtNLnDdt1ZCuN4A+BwaFoM9MJVp5QO5y2JLov7HkxZbc545zNLXSVYY5rYFmQCpgOcL4ME6NS6EjphtdPa8tb12LR9+TJYlJoGS2bYQtqWkGDf3D25BM9n7kniNTPiwI1apcg8HEb2A6LowvWe5dYVBAvYSdJ+VVCF4sSnNxpD0Cz0tE5lrih8u3ZVJLetYGyRuv7Ig2tSWoJdvtrxYEsg+LVlW4I2hr/orRlgMA/a9kqcHtqP2VFItqYLWXnSHnxnJ0zDmAd9t1PE7VFN+n//H1gSkhw='  # noqa: E501 (polígonos embutidos)

_POLY: dict[str, list[list[float]]] = {
    n: r[0] for n, r in json.loads(zlib.decompress(base64.b64decode(_GEO_B64))).items()
}  # {NOME: [[lon, lat], ...]}
_BBOX = {
    n: (min(p[0] for p in r), min(p[1] for p in r), max(p[0] for p in r), max(p[1] for p in r))
    for n, r in _POLY.items()
}

NOMES_BONITOS = {
    'ARICANDUVA-FORMOSA-CARRAO': 'Aricanduva/Vila Formosa', 'BUTANTA': 'Butantã', 'CAMPO LIMPO': 'Campo Limpo',
    'CASA VERDE-CACHOEIRINHA': 'Casa Verde/Cachoeirinha', 'CIDADE ADEMAR': 'Cidade Ademar',
    'CIDADE TIRADENTES': 'Cidade Tiradentes', 'ERMELINO MATARAZZO': 'Ermelino Matarazzo',
    'FREGUESIA-BRASILANDIA': 'Freguesia do Ó/Brasilândia', 'GUAIANASES': 'Guaianases', 'IPIRANGA': 'Ipiranga',
    'ITAIM PAULISTA': 'Itaim Paulista', 'ITAQUERA': 'Itaquera', 'JABAQUARA': 'Jabaquara',
    'JACANA-TREMEMBE': 'Jaçanã/Tremembé', 'LAPA': 'Lapa', 'M BOI MIRIM': "M'Boi Mirim", 'MOOCA': 'Mooca',
    'PARELHEIROS': 'Parelheiros', 'PENHA': 'Penha', 'PERUS': 'Perus', 'PINHEIROS': 'Pinheiros',
    'PIRITUBA-JARAGUA': 'Pirituba/Jaraguá', 'SANTANA-TUCURUVI': 'Santana/Tucuruvi', 'SANTO AMARO': 'Santo Amaro',
    'SAO MATEUS': 'São Mateus', 'SAO MIGUEL': 'São Miguel', 'SAPOPEMBA': 'Sapopemba', 'SE': 'Sé',
    'SOCORRO': 'Capela do Socorro', 'VILA MARIA-VILA GUILHERME': 'Vila Maria/Vila Guilherme',
    'VILA MARIANA': 'Vila Mariana', 'VILA PRUDENTE': 'Vila Prudente',
}
assert set(NOMES_BONITOS) == set(_POLY)
SUBPREFEITURAS = sorted(_POLY)

NAO_LOCALIZADO = 'Não localizado'


def _dentro(x: float, y: float, anel) -> bool:
    dentro = False
    j = len(anel) - 1
    for i in range(len(anel)):
        xi, yi = anel[i]
        xj, yj = anel[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            dentro = not dentro
        j = i
    return dentro


def _dist_ao_anel(x: float, y: float, anel) -> float:
    melhor = 9e9
    for i in range(len(anel) - 1):
        (x1, y1), (x2, y2) = anel[i], anel[i + 1]
        dx, dy = x2 - x1, y2 - y1
        t = 0 if dx == dy == 0 else max(0, min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)))
        melhor = min(melhor, ((x - (x1 + t * dx)) ** 2 + (y - (y1 + t * dy)) ** 2) ** 0.5)
    return melhor


def subprefeitura_do_ponto(lat: float, lon: float) -> str | None:
    """Nome canônico da subprefeitura que contém o ponto, ou None (fora do município)."""
    for n, anel in _POLY.items():
        x0, y0, x1, y1 = _BBOX[n]
        if x0 <= lon <= x1 and y0 <= lat <= y1 and _dentro(lon, lat, anel):
            return n
    melhor, dmin = None, 0.003
    for n, anel in _POLY.items():
        d = _dist_ao_anel(lon, lat, anel)
        if d < dmin:
            melhor, dmin = n, d
    return melhor


def ponto_aleatorio_em(sub: str, rng) -> tuple[float, float]:
    """(lat, lon) sorteado uniformemente dentro do polígono da subprefeitura."""
    x0, y0, x1, y1 = _BBOX[sub]
    anel = _POLY[sub]
    for _ in range(10_000):
        lon, lat = rng.uniform(x0, x1), rng.uniform(y0, y1)
        if _dentro(lon, lat, anel):
            return round(lat, 6), round(lon, 6)
    raise RuntimeError(f'não achei ponto dentro de {sub}')


def norm_endereco(e: str | None) -> str:
    """Chave de endereço: sem acento, minúsculo, só letras/números (cache do geocodificador)."""
    t = unicodedata.normalize('NFKD', str(e or '')).encode('ascii', 'ignore').decode().lower()
    return re.sub(r'[^a-z0-9]+', ' ', t).strip()


# ---------------------------------------------------------------- ruas reais (OpenStreetMap)
# pipeline/ref/ruas_sp.csv: uma linha por rua residencial com nome único na cidade e um ponto SOBRE a rua
# (vértice do meio do traçado). Gerado uma vez por `python -m pipeline.tools.baixar_ruas_osm`.
# Só a geografia é real: nenhum número de imóvel, empresa ou processo vem daí.
# Dados © colaboradores do OpenStreetMap, licença ODbL.
RUAS_CSV = Path(__file__).resolve().parent / 'ref' / 'ruas_sp.csv'

# peso de cada subprefeitura ao sortear endereços: HIS/HMP de mercado se concentra no centro expandido
PESOS_SUB = {s: 1.0 for s in SUBPREFEITURAS}
PESOS_SUB.update({'SE': 6, 'PINHEIROS': 5, 'VILA MARIANA': 5, 'MOOCA': 5, 'LAPA': 4, 'BUTANTA': 3,
                  'SANTO AMARO': 3, 'IPIRANGA': 3, 'SANTANA-TUCURUVI': 3, 'PENHA': 2, 'VILA PRUDENTE': 2,
                  'JABAQUARA': 2, 'CASA VERDE-CACHOEIRINHA': 2, 'PARELHEIROS': 0.2, 'PERUS': 0.3})

_ABREV = [(r'^r ', 'rua '), (r'^av ', 'avenida '), (r'^al ', 'alameda '), (r'^tv ', 'travessa '),
          (r'^trav ', 'travessa '), (r'^pca ', 'praca '), (r'^est ', 'estrada ')]


def chave_rua(endereco: str | None) -> str:
    """Nome da rua normalizado, sem número/complemento e com abreviações expandidas ('R.' -> 'rua').

    Número faz parte do nome quando vem logo depois do tipo ("Rua 1 Itaquera") ou de uma data
    ("Rua 25 de Março"); depois de vírgula, de "nº" ou no meio/fim do nome é o número do imóvel.
    """
    base = re.split(r',|\bn[º°o.]?\s*\d', str(endereco or ''), maxsplit=1)[0]
    palavras = norm_endereco(base).split()
    nome: list[str] = []
    for i, p in enumerate(palavras):
        data = i + 1 < len(palavras) and palavras[i + 1] in ('de', 'da', 'do')
        if p.isdigit() and i >= 2 and not data:
            break                                          # daqui para frente é o número do imóvel
        nome.append(p)
    t = ' '.join(nome)
    for padrao, troca in _ABREV:
        t = re.sub(padrao, troca, t)
    return t


@lru_cache(maxsize=1)
def ruas(caminho: str | None = None) -> dict[str, list[dict]]:
    """{subprefeitura: [{'logradouro', 'lat', 'lon'}, ...]} ou {} se o CSV não existir."""
    p = Path(caminho) if caminho else RUAS_CSV
    if not p.exists():
        return {}
    out: dict[str, list[dict]] = {}
    with p.open(encoding='utf-8') as f:
        for rua in csv.DictReader(f):
            out.setdefault(rua['subprefeitura'], []).append(
                {'logradouro': rua['logradouro'], 'lat': float(rua['lat']), 'lon': float(rua['lon'])})
    return out


@lru_cache(maxsize=1)
def _indice_ruas(caminho: str | None = None) -> dict[str, tuple[float, float]]:
    return {chave_rua(r['logradouro']): (r['lat'], r['lon']) for lista in ruas(caminho).values() for r in lista}


def ponto_da_rua(endereco: str, caminho: str | None = None) -> tuple[float, float] | None:
    """Coordenada da rua do endereço, se ela estiver no CSV de ruas reais."""
    return _indice_ruas(caminho).get(chave_rua(endereco))
