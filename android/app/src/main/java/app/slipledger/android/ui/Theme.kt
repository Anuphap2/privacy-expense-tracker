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

// Same values as the light and dark tokens in src/index.css, so both tabs look like one app
data class DogPalette(
    val canvas: Color,
    val surface: Color,
    val border: Color,
    val borderSubtle: Color,
    val borderStrong: Color,
    val inkPrimary: Color,
    val inkSecondary: Color,
    val forest: Color,
    val forestDark: Color,
    val forestTint: Color,
    val forestText: Color,
    val expenseRed: Color,
    val expenseTint: Color,
    val incomeGreen: Color,
    val warningAmber: Color,
    val warningTint: Color,
    val warningBorder: Color,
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
    canvas = Color(0xFFF4F7F4),
    surface = Color(0xFFFFFFFF),
    border = Color(0xFFDDE5DD),
    borderSubtle = Color(0xFFEEF3EE),
    borderStrong = Color(0xFFC2D0C4),
    inkPrimary = Color(0xFF1C231F),
    inkSecondary = Color(0xFF5C6A62),
    forest = Color(0xFF1E7E4E),
    forestDark = Color(0xFF145A36),
    forestTint = Color(0xFFE7F6ED),
    forestText = Color(0xFF1E7E4E),
    expenseRed = Color(0xFFB91C1C),
    expenseTint = Color(0xFFFEF2F2),
    incomeGreen = Color(0xFF167948),
    warningAmber = Color(0xFF8C510A),
    warningTint = Color(0xFFFFF7E6),
    warningBorder = Color(0xFFE8C078),
    foodBg = Color(0xFFFFF1E4),
    foodFg = Color(0xFFB54F0A),
    travelBg = Color(0xFFE8F4FD),
    travelFg = Color(0xFF0369A1),
    shopBg = Color(0xFFFCEBF4),
    shopFg = Color(0xFFBE185D),
    billBg = Color(0xFFEFEBFD),
    billFg = Color(0xFF6D28D9),
    healthBg = Color(0xFFE6F7F5),
    healthFg = Color(0xFF0F766E),
    generalBg = Color(0xFFEDF1ED),
    generalFg = Color(0xFF5C6A62)
)

val DogDarkPalette = DogPalette(
    canvas = Color(0xFF121618),
    surface = Color(0xFF1B2023),
    border = Color(0xFF2C3438),
    borderSubtle = Color(0xFF232A2E),
    borderStrong = Color(0xFF404B50),
    inkPrimary = Color(0xFFF2F6F3),
    inkSecondary = Color(0xFF9AA9A1),
    forest = Color(0xFF1E7E4E),
    forestDark = Color(0xFF86EFAC),
    forestTint = Color(0xFF152D21),
    forestText = Color(0xFF4ADE80),
    expenseRed = Color(0xFFFCA5A5),
    expenseTint = Color(0xFF30191C),
    incomeGreen = Color(0xFF4ADE80),
    warningAmber = Color(0xFFFCD34D),
    warningTint = Color(0xFF2A2113),
    warningBorder = Color(0xFF5C4321),
    foodBg = Color(0xFF322116),
    foodFg = Color(0xFFFDBA74),
    travelBg = Color(0xFF152938),
    travelFg = Color(0xFF7DD3FC),
    shopBg = Color(0xFF321A2A),
    shopFg = Color(0xFFF9A8D4),
    billBg = Color(0xFF251E38),
    billFg = Color(0xFFC4B5FD),
    healthBg = Color(0xFF132D2B),
    healthFg = Color(0xFF5EEAD4),
    generalBg = Color(0xFF262D30),
    generalFg = Color(0xFF9AA9A1)
)

val LocalDogColors = staticCompositionLocalOf { DogLightPalette }

@Composable
fun SlipLedgerTheme(
    darkTheme: Boolean = false,
    content: @Composable () -> Unit
) {
    val palette = if (darkTheme) DogDarkPalette else DogLightPalette
    val scheme = if (darkTheme) {
        darkColorScheme(
            primary = palette.forest,
            onPrimary = Color.White,
            primaryContainer = palette.forestTint,
            onPrimaryContainer = palette.forestDark,
            background = palette.canvas,
            onBackground = palette.inkPrimary,
            surface = palette.surface,
            onSurface = palette.inkPrimary,
            outline = palette.border,
            error = palette.expenseRed,
            onError = Color.White
        )
    } else {
        lightColorScheme(
            primary = palette.forest,
            onPrimary = Color.White,
            primaryContainer = palette.forestTint,
            onPrimaryContainer = palette.forestDark,
            background = palette.canvas,
            onBackground = palette.inkPrimary,
            surface = palette.surface,
            onSurface = palette.inkPrimary,
            outline = palette.border,
            error = palette.expenseRed,
            onError = Color.White
        )
    }

    val typography = Typography(
        titleLarge = TextStyle(
            fontWeight = FontWeight.Bold,
            fontSize = 18.sp,
            lineHeight = 24.sp,
            color = palette.inkPrimary
        ),
        titleMedium = TextStyle(
            fontWeight = FontWeight.SemiBold,
            fontSize = 15.sp,
            lineHeight = 20.sp,
            color = palette.inkPrimary
        ),
        bodyMedium = TextStyle(
            fontWeight = FontWeight.Normal,
            fontSize = 14.sp,
            lineHeight = 20.sp,
            color = palette.inkPrimary
        ),
        bodySmall = TextStyle(
            fontWeight = FontWeight.Normal,
            fontSize = 12.sp,
            lineHeight = 17.sp,
            color = palette.inkSecondary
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
