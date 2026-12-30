package app.slipledger.android.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

// Same values as the light and dark tokens in src/index.css, so web and native screens look like one app
data class DogPalette(
    val canvas: Color,
    val surface: Color,
    val subtle: Color,
    val hairline: Color,
    val switchOff: Color,
    val ink: Color,
    val muted: Color,
    val hero: Color,
    val heroMuted: Color,
    val accent: Color,
    val accentTint: Color,
    val accentInk: Color,
    val accentText: Color,
    val action: Color,
    val actionInk: Color,
    val danger: Color,
    val income: Color,
    val warn: Color,
    val warnTint: Color,
    val toastBg: Color,
    val toastFg: Color,
    val toastBorder: Color,
    val foodBg: Color,
    val foodFg: Color,
    val travelBg: Color,
    val travelFg: Color,
    val shopBg: Color,
    val shopFg: Color,
    val billBg: Color,
    val billFg: Color,
    val healthBg: Color,
    val healthFg: Color,
    val generalBg: Color,
    val generalFg: Color
)

val DogLightPalette = DogPalette(
    canvas = Color(0xFFF3F5F4),
    surface = Color(0xFFFFFFFF),
    subtle = Color(0xFFEEF2F0),
    hairline = Color(0xFFE1E7E4),
    switchOff = Color(0xFF8A978F),
    ink = Color(0xFF17211C),
    muted = Color(0xFF56635C),
    hero = Color(0xFF114B36),
    heroMuted = Color(0xFFB7D3C5),
    accent = Color(0xFF17694A),
    accentTint = Color(0xFFE3F1EA),
    accentInk = Color(0xFF0F4D35),
    accentText = Color(0xFF17694A),
    action = Color(0xFFF2994A),
    actionInk = Color(0xFF2B1703),
    danger = Color(0xFFA82715),
    income = Color(0xFF0F6B45),
    warn = Color(0xFF8A4508),
    warnTint = Color(0xFFFFF1E2),
    toastBg = Color(0xFF14241D),
    toastFg = Color(0xFFF3F8F5),
    toastBorder = Color(0x26FFFFFF),
    foodBg = Color(0xFFFFF0E2),
    foodFg = Color(0xFFA34708),
    travelBg = Color(0xFFE6F2FB),
    travelFg = Color(0xFF075E92),
    shopBg = Color(0xFFFBEAF2),
    shopFg = Color(0xFFA8174F),
    billBg = Color(0xFFEEEBFB),
    billFg = Color(0xFF5B2BB8),
    healthBg = Color(0xFFE2F4F2),
    healthFg = Color(0xFF0C6660),
    generalBg = Color(0xFFEBEFED),
    generalFg = Color(0xFF4C5952)
)

val DogDarkPalette = DogPalette(
    canvas = Color(0xFF101513),
    surface = Color(0xFF171D1A),
    subtle = Color(0xFF212925),
    hairline = Color(0xFF29322E),
    switchOff = Color(0xFF66756D),
    ink = Color(0xFFEEF3F0),
    muted = Color(0xFFA3B0A9),
    hero = Color(0xFF0F3B2B),
    heroMuted = Color(0xFFA9C9B9),
    accent = Color(0xFF1D7A56),
    accentTint = Color(0xFF17342A),
    accentInk = Color(0xFFA5E3C4),
    accentText = Color(0xFF6FCF9F),
    action = Color(0xFFF2994A),
    actionInk = Color(0xFF2B1703),
    danger = Color(0xFFFFB0A1),
    income = Color(0xFF6FCF9F),
    warn = Color(0xFFF7BD85),
    warnTint = Color(0xFF33241A),
    toastBg = Color(0xFF1D2C25),
    toastFg = Color(0xFFF2F8F5),
    toastBorder = Color(0xFF354C41),
    foodBg = Color(0xFF352317),
    foodFg = Color(0xFFFDBA74),
    travelBg = Color(0xFF172C3B),
    travelFg = Color(0xFF8AD2FA),
    shopBg = Color(0xFF361D2B),
    shopFg = Color(0xFFF9A8D4),
    billBg = Color(0xFF29223D),
    billFg = Color(0xFFC9BBFD),
    healthBg = Color(0xFF15312E),
    healthFg = Color(0xFF72E2D4),
    generalBg = Color(0xFF28312D),
    generalFg = Color(0xFFB1BDB6)
)

val LocalDogColors = staticCompositionLocalOf { DogLightPalette }

@Composable
fun SlipLedgerTheme(
    darkTheme: Boolean = false,
    content: @Composable () -> Unit
) {
    val palette = if (darkTheme) DogDarkPalette else DogLightPalette
    val base = if (darkTheme) darkColorScheme() else lightColorScheme()
    val scheme = base.copy(
        primary = palette.accent,
        onPrimary = Color.White,
        primaryContainer = palette.accentTint,
        onPrimaryContainer = palette.accentInk,
        background = palette.canvas,
        onBackground = palette.ink,
        surface = palette.surface,
        onSurface = palette.ink,
        onSurfaceVariant = palette.muted,
        outline = palette.hairline,
        error = palette.danger
    )

    val typography = Typography(
        titleLarge = TextStyle(
            fontWeight = FontWeight.SemiBold,
            fontSize = 20.sp,
            lineHeight = 28.sp,
            color = palette.ink
        ),
        titleMedium = TextStyle(
            fontWeight = FontWeight.SemiBold,
            fontSize = 17.sp,
            lineHeight = 26.sp,
            color = palette.ink
        ),
        bodyLarge = TextStyle(
            fontWeight = FontWeight.Medium,
            fontSize = 15.sp,
            lineHeight = 23.sp,
            color = palette.ink
        ),
        bodyMedium = TextStyle(
            fontWeight = FontWeight.Normal,
            fontSize = 13.sp,
            lineHeight = 20.sp,
            color = palette.muted
        )
    )

    CompositionLocalProvider(LocalDogColors provides palette) {
        MaterialTheme(
            colorScheme = scheme,
            typography = typography,
            content = content
        )
    }
}
