package app.slipledger.android.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

object SlipColors {
    val Canvas = Color(0xFFF6F6F3)
    val Surface = Color(0xFFFFFFFF)
    val Border = Color(0xFFE4E4DE)
    val BorderSubtle = Color(0xFFEFEFEB)
    val InkPrimary = Color(0xFF181816)
    val InkSecondary = Color(0xFF66655E)
    val Forest = Color(0xFF166534)
    val ForestDark = Color(0xFF14532D)
    val ForestTint = Color(0xFFEDF7F0)
    val ExpenseRed = Color(0xFFB91C1C)
    val ExpenseTint = Color(0xFFFDF2F2)
    val IncomeGreen = Color(0xFF15803D)
    val WarningAmber = Color(0xFF92400E)
    val WarningTint = Color(0xFFFFFBEB)
}

private val SlipColorScheme = lightColorScheme(
    primary = SlipColors.Forest,
    onPrimary = Color.White,
    primaryContainer = SlipColors.ForestTint,
    onPrimaryContainer = SlipColors.ForestDark,
    background = SlipColors.Canvas,
    onBackground = SlipColors.InkPrimary,
    surface = SlipColors.Surface,
    onSurface = SlipColors.InkPrimary,
    surfaceVariant = SlipColors.Canvas,
    onSurfaceVariant = SlipColors.InkSecondary,
    outline = SlipColors.Border,
    error = SlipColors.ExpenseRed,
    onError = Color.White
)

private val SlipTypography = Typography(
    titleLarge = TextStyle(
        fontWeight = FontWeight.Bold,
        fontSize = 18.sp,
        lineHeight = 24.sp,
        color = SlipColors.InkPrimary
    ),
    titleMedium = TextStyle(
        fontWeight = FontWeight.SemiBold,
        fontSize = 15.sp,
        lineHeight = 20.sp,
        color = SlipColors.InkPrimary
    ),
    bodyMedium = TextStyle(
        fontWeight = FontWeight.Normal,
        fontSize = 14.sp,
        lineHeight = 20.sp,
        color = SlipColors.InkPrimary
    ),
    bodySmall = TextStyle(
        fontWeight = FontWeight.Normal,
        fontSize = 12.sp,
        lineHeight = 17.sp,
        color = SlipColors.InkSecondary
    ),
    labelMedium = TextStyle(
        fontWeight = FontWeight.SemiBold,
        fontSize = 12.sp,
        lineHeight = 16.sp,
        color = SlipColors.InkPrimary
    )
)

@Composable
fun SlipLedgerTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = SlipColorScheme,
        typography = SlipTypography,
        content = content
    )
}
