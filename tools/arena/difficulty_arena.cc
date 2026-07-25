#include "arena_core.h"
#include "vibe_othello/board_core/board.h"
#include "vibe_othello/evaluation/pattern_artifact.h"
#include "vibe_othello/evaluation/phase_aware_evaluator.h"
#include "vibe_othello/opponent/opponent.h"

#include <algorithm>
#include <array>
#include <bit>
#include <charconv>
#include <chrono>
#include <cstdint>
#include <filesystem>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <limits>
#include <optional>
#include <sstream>
#include <string>
#include <string_view>
#include <vector>

namespace {

namespace arena = vibe_othello::tools::arena;
namespace board = vibe_othello::board_core;
namespace evaluation = vibe_othello::evaluation;
namespace opponent = vibe_othello::opponent;
namespace search = vibe_othello::search;

struct Args {
  std::filesystem::path artifact_manifest;
  std::filesystem::path openings;
  std::filesystem::path report_out;
  std::string stronger_config;
  std::string weaker_config;
  int stronger_level = 0;
  int weaker_level = 0;
  int opening_limit = 0;
  std::uint64_t seed = 0;
};

struct LoadedEvaluator {
  std::string artifact_id;
  std::string pattern_set_id;
  std::string weights_checksum;
  std::uint16_t score_scale = 0;
  std::uint16_t trained_phase_mask = 0;
  std::optional<std::uint8_t> fallback_additive_through_phase;
  evaluation::PhaseAwareEvaluator evaluator;
};

struct SideStats {
  std::uint64_t moves = 0;
  std::uint64_t rank_sum = 0;
  std::uint64_t rank_one = 0;
  std::uint64_t candidate_sum = 0;
  std::uint64_t nodes = 0;
};

struct GameResult {
  int black_discs = 0;
  int white_discs = 0;
  int stronger_disc_diff = 0;
  double stronger_score = 0.0;
  bool valid = false;
  std::string reason;
};

struct Summary {
  int games = 0;
  int stronger_wins = 0;
  int draws = 0;
  int stronger_losses = 0;
  int invalid_games = 0;
  int stronger_disc_diff_sum = 0;
  double stronger_score = 0.0;
  SideStats stronger;
  SideStats weaker;
  struct OpeningPair {
    std::string opening_id;
    int valid_games = 0;
    double stronger_score = 0.0;
    int stronger_disc_diff_sum = 0;
  };
  std::vector<OpeningPair> opening_pairs;
};

template <typename Integer> std::optional<Integer> parse_integer(std::string_view text) {
  if (text.empty()) {
    return std::nullopt;
  }
  Integer value = 0;
  const char* begin = text.data();
  const char* end = text.data() + text.size();
  const auto [ptr, error] = std::from_chars(begin, end, value);
  if (error != std::errc{} || ptr != end) {
    return std::nullopt;
  }
  return value;
}

std::optional<Args> parse_args(int argc, char** argv) {
  Args args;
  for (int index = 1; index < argc; ++index) {
    const std::string_view option{argv[index]};
    if (index + 1 >= argc) {
      std::cerr << option << " requires a value\n";
      return std::nullopt;
    }
    const std::string_view value{argv[++index]};
    if (option == "--artifact-manifest") {
      args.artifact_manifest = value;
    } else if (option == "--openings") {
      args.openings = value;
    } else if (option == "--report-out") {
      args.report_out = value;
    } else if (option == "--stronger-config") {
      args.stronger_config = value;
    } else if (option == "--weaker-config") {
      args.weaker_config = value;
    } else if (option == "--stronger-level") {
      const auto parsed = parse_integer<int>(value);
      if (!parsed.has_value())
        return std::nullopt;
      args.stronger_level = *parsed;
    } else if (option == "--weaker-level") {
      const auto parsed = parse_integer<int>(value);
      if (!parsed.has_value())
        return std::nullopt;
      args.weaker_level = *parsed;
    } else if (option == "--opening-limit") {
      const auto parsed = parse_integer<int>(value);
      if (!parsed.has_value() || *parsed < 0)
        return std::nullopt;
      args.opening_limit = *parsed;
    } else if (option == "--seed") {
      const auto parsed = parse_integer<std::uint64_t>(value);
      if (!parsed.has_value())
        return std::nullopt;
      args.seed = *parsed;
    } else {
      std::cerr << "unknown option: " << option << '\n';
      return std::nullopt;
    }
  }
  if (args.artifact_manifest.empty() || args.openings.empty() || args.report_out.empty() ||
      args.stronger_config.empty() || args.weaker_config.empty() || args.stronger_level < 1 ||
      args.stronger_level > 10 || args.weaker_level < 1 || args.weaker_level > 10) {
    std::cerr << "artifact, openings, report, levels, and both configs are required\n";
    return std::nullopt;
  }
  return args;
}

std::vector<std::string_view> split(std::string_view text, char delimiter) {
  std::vector<std::string_view> fields;
  std::size_t offset = 0;
  while (offset <= text.size()) {
    const std::size_t end = text.find(delimiter, offset);
    fields.push_back(end == std::string_view::npos ? text.substr(offset)
                                                   : text.substr(offset, end - offset));
    if (end == std::string_view::npos)
      break;
    offset = end + 1;
  }
  return fields;
}

std::optional<opponent::Config> parse_config(std::string_view text) {
  // preset,max_depth,max_nodes,max_time_ms,exact,best_permille,rank_limit,percent_permille,
  // corner_preference,corner_preference_permille,flip_count_preference_permille
  const std::vector<std::string_view> fields = split(text, ',');
  if (fields.size() != 11) {
    return std::nullopt;
  }
  opponent::SearchPreset preset{};
  if (fields[0] == "easy") {
    preset = opponent::SearchPreset::easy;
  } else if (fields[0] == "normal") {
    preset = opponent::SearchPreset::normal;
  } else if (fields[0] == "hard") {
    preset = opponent::SearchPreset::hard;
  } else {
    return std::nullopt;
  }
  opponent::CornerPreference corner_preference{};
  if (fields[8] == "none") {
    corner_preference = opponent::CornerPreference::none;
  } else if (fields[8] == "searched-best") {
    corner_preference = opponent::CornerPreference::searched_best;
  } else if (fields[8] == "probabilistic") {
    corner_preference = opponent::CornerPreference::probabilistic;
  } else {
    return std::nullopt;
  }
  const auto max_depth = parse_integer<int>(fields[1]);
  const auto max_nodes = parse_integer<std::uint64_t>(fields[2]);
  const auto max_time_ms = parse_integer<std::uint64_t>(fields[3]);
  const auto exact = parse_integer<unsigned int>(fields[4]);
  const auto best = parse_integer<unsigned int>(fields[5]);
  const auto rank = parse_integer<unsigned int>(fields[6]);
  const auto percent = parse_integer<unsigned int>(fields[7]);
  const auto corner_preference_permille = parse_integer<unsigned int>(fields[9]);
  const auto flip_count_preference = parse_integer<unsigned int>(fields[10]);
  if (!max_depth.has_value() || !max_nodes.has_value() || !max_time_ms.has_value() ||
      !exact.has_value() || !best.has_value() || !rank.has_value() || !percent.has_value() ||
      !corner_preference_permille.has_value() || !flip_count_preference.has_value() ||
      *max_depth > std::numeric_limits<search::Depth>::max() ||
      *max_time_ms > static_cast<std::uint64_t>(std::chrono::milliseconds::max().count()) ||
      *exact > std::numeric_limits<std::uint8_t>::max() ||
      *best > std::numeric_limits<std::uint16_t>::max() ||
      *rank > std::numeric_limits<std::uint8_t>::max() ||
      *percent > std::numeric_limits<std::uint16_t>::max() ||
      *corner_preference_permille > std::numeric_limits<std::uint16_t>::max() ||
      *flip_count_preference > std::numeric_limits<std::uint16_t>::max()) {
    return std::nullopt;
  }
  opponent::Config config{
      .search =
          opponent::SearchConfig{
              .limits =
                  search::SearchLimits{
                      .max_depth = static_cast<search::Depth>(*max_depth),
                      .max_nodes = *max_nodes,
                      .max_time = std::chrono::milliseconds{*max_time_ms},
                  },
              .preset = preset,
              .exact_endgame_empties = static_cast<std::uint8_t>(*exact),
          },
      .selection =
          opponent::SelectionConfig{
              .best_move_probability_permille = static_cast<std::uint16_t>(*best),
              .candidate_rank_limit = static_cast<std::uint8_t>(*rank),
              .candidate_percent_permille = static_cast<std::uint16_t>(*percent),
              .corner_preference = corner_preference,
              .corner_preference_permille = static_cast<std::uint16_t>(*corner_preference_permille),
              .flip_count_preference_permille = static_cast<std::uint16_t>(*flip_count_preference),
          },
  };
  if (!opponent::is_valid(config)) {
    return std::nullopt;
  }
  return config;
}

std::optional<std::string> read_text(const std::filesystem::path& path) {
  std::ifstream input(path, std::ios::binary);
  if (!input)
    return std::nullopt;
  std::ostringstream output;
  output << input.rdbuf();
  if (!input.good() && !input.eof())
    return std::nullopt;
  return output.str();
}

std::uint16_t trained_phase_mask(const std::optional<std::vector<std::uint8_t>>& phases) noexcept {
  std::uint16_t mask = 0;
  if (phases.has_value()) {
    for (const std::uint8_t phase : *phases) {
      mask |= static_cast<std::uint16_t>(std::uint16_t{1} << phase);
    }
  }
  return mask;
}

std::optional<LoadedEvaluator> load_evaluator(const std::filesystem::path& manifest) {
  evaluation::PatternArtifactLoadResult result = evaluation::load_pattern_artifact(manifest);
  if (!result.ok()) {
    std::cerr << result.error << '\n';
    return std::nullopt;
  }
  evaluation::LoadedPatternArtifact artifact = std::move(*result.artifact);
  const std::string artifact_id = artifact.artifact_id;
  const std::string pattern_set_id = artifact.pattern_set_id;
  const std::string weights_checksum = artifact.weights_checksum;
  const std::uint16_t score_scale = artifact.weights.score_scale();
  const std::uint16_t phase_mask = trained_phase_mask(artifact.trained_phases);
  const auto fallback = artifact.fallback_additive_through_phase;
  return LoadedEvaluator{
      .artifact_id = artifact_id,
      .pattern_set_id = pattern_set_id,
      .weights_checksum = weights_checksum,
      .score_scale = score_scale,
      .trained_phase_mask = phase_mask,
      .fallback_additive_through_phase = fallback,
      .evaluator = evaluation::PhaseAwareEvaluator{std::move(artifact.weights),
                                                   std::move(artifact.feature_set),
                                                   std::move(artifact.trained_phases),
                                                   artifact.fallback_additive_through_phase},
  };
}

search::ProbCutRuntimeIdentityV1 runtime_identity(const LoadedEvaluator& evaluator) {
  return search::ProbCutRuntimeIdentityV1{
      .evaluator_family = evaluator.pattern_set_id,
      .artifact_family = evaluator.artifact_id,
      .weights_checksum = evaluator.weights_checksum,
      .score_scale = evaluator.score_scale,
      .trained_phase_mask = evaluator.trained_phase_mask,
      .fallback_additive_through_phase = evaluator.fallback_additive_through_phase,
  };
}

std::uint64_t fnv1a(std::string_view text) noexcept {
  std::uint64_t hash = UINT64_C(14695981039346656037);
  for (const unsigned char value : text) {
    hash ^= value;
    hash *= UINT64_C(1099511628211);
  }
  return hash;
}

search::SearchSession make_session() {
  return search::SearchSession{search::SearchSessionConfig{
      .profile = search::SearchPlatformProfile::wasm,
      .transposition_table =
          search::TranspositionTableConfig{
              .capacity = 8 * 1024 * 1024,
              .unit = search::TranspositionTableCapacityUnit::bytes,
          },
  }};
}

void add_move_stats(const opponent::MoveResult& move, SideStats* stats) {
  ++stats->moves;
  stats->rank_sum += move.selected_rank;
  stats->rank_one += move.selected_rank == 1 ? 1 : 0;
  stats->candidate_sum += move.candidate_count;
  stats->nodes += move.search.nodes;
}

GameResult play_game(const arena::Opening& opening, bool stronger_is_black,
                     const opponent::Config& stronger, const opponent::Config& weaker,
                     LoadedEvaluator* evaluator, std::uint64_t game_seed, SideStats* stronger_stats,
                     SideStats* weaker_stats) {
  board::Position position{};
  std::string replay_error;
  if (!arena::replay_moves(opening.moves, &position, &replay_error)) {
    return GameResult{.reason = replay_error};
  }
  search::SearchSession black_session = make_session();
  search::SearchSession white_session = make_session();
  std::uint32_t ply = static_cast<std::uint32_t>(opening.moves.size());
  while (!board::is_terminal(position) && ply < 128) {
    if (!board::has_legal_move(position)) {
      board::MoveDelta pass{};
      if (!board::apply_pass(&position, &pass)) {
        return GameResult{.reason = "illegal pass"};
      }
      ++ply;
      continue;
    }

    const bool side_is_black = position.side_to_move == board::Color::black;
    const bool side_is_stronger = side_is_black == stronger_is_black;
    const opponent::Config& config = side_is_stronger ? stronger : weaker;
    search::SearchSession& session = side_is_black ? black_session : white_session;
    const std::uint64_t random_key =
        game_seed ^ (UINT64_C(0x9e3779b97f4a7c15) * (static_cast<std::uint64_t>(ply) + 1));
    const opponent::MoveResult selected = opponent::choose_move(
        session, position, evaluator->evaluator, config, random_key, runtime_identity(*evaluator));
    if (selected.status != opponent::MoveStatus::ok || !selected.move.has_value() ||
        selected.move->kind != board::MoveKind::normal) {
      return GameResult{.reason = "opponent search failed"};
    }
    board::MoveDelta delta{};
    if (!board::apply_move(&position, *selected.move, &delta)) {
      return GameResult{.reason = "opponent returned illegal move"};
    }
    add_move_stats(selected, side_is_stronger ? stronger_stats : weaker_stats);
    ++ply;
  }
  if (!board::is_terminal(position)) {
    return GameResult{.reason = "game exceeded ply limit"};
  }
  const int black = std::popcount(board::black_discs(position));
  const int white = std::popcount(board::white_discs(position));
  const int stronger_diff = stronger_is_black ? black - white : white - black;
  return GameResult{
      .black_discs = black,
      .white_discs = white,
      .stronger_disc_diff = stronger_diff,
      .stronger_score = stronger_diff > 0    ? 1.0
                        : stronger_diff == 0 ? 0.5
                                             : 0.0,
      .valid = true,
      .reason = "terminal",
  };
}

void add_game(const GameResult& game, Summary* summary) {
  ++summary->games;
  if (!game.valid) {
    ++summary->invalid_games;
    return;
  }
  summary->stronger_score += game.stronger_score;
  summary->stronger_disc_diff_sum += game.stronger_disc_diff;
  if (game.stronger_score == 1.0) {
    ++summary->stronger_wins;
  } else if (game.stronger_score == 0.5) {
    ++summary->draws;
  } else {
    ++summary->stronger_losses;
  }
}

double rate(double numerator, double denominator) noexcept {
  return denominator == 0.0 ? 0.0 : numerator / denominator;
}

void write_side_stats(std::ostream& output, const SideStats& stats) {
  output << "{\"moves\": " << stats.moves << ", \"rank_one_moves\": " << stats.rank_one
         << ", \"rank_sum\": " << stats.rank_sum << ", \"candidate_sum\": " << stats.candidate_sum
         << ", \"rank_one_rate\": " << rate(stats.rank_one, stats.moves)
         << ", \"mean_selected_rank\": " << rate(stats.rank_sum, stats.moves)
         << ", \"mean_candidates\": " << rate(stats.candidate_sum, stats.moves)
         << ", \"nodes\": " << stats.nodes << '}';
}

bool write_report(const Args& args, const LoadedEvaluator& evaluator, const Summary& summary,
                  int openings_used) {
  if (!args.report_out.parent_path().empty()) {
    std::filesystem::create_directories(args.report_out.parent_path());
  }
  std::ofstream output(args.report_out);
  if (!output)
    return false;
  output << std::fixed << std::setprecision(6);
  output << "{\n  \"schema_version\": 2,\n  \"profile_set_measurement\": \"difficulty-v1\",\n";
  output << "  \"artifact_id\": \"" << arena::json_escape(evaluator.artifact_id) << "\",\n";
  output << "  \"artifact_weights_checksum\": \"" << arena::json_escape(evaluator.weights_checksum)
         << "\",\n";
  output << "  \"stronger_level\": " << args.stronger_level
         << ", \"weaker_level\": " << args.weaker_level << ",\n";
  output << "  \"stronger_config\": \"" << arena::json_escape(args.stronger_config)
         << "\",\n  \"weaker_config\": \"" << arena::json_escape(args.weaker_config) << "\",\n";
  output << "  \"seed\": " << args.seed << ", \"openings\": " << openings_used
         << ", \"games\": " << summary.games << ",\n";
  output << "  \"stronger_wins\": " << summary.stronger_wins << ", \"draws\": " << summary.draws
         << ", \"stronger_losses\": " << summary.stronger_losses
         << ", \"invalid_games\": " << summary.invalid_games << ",\n";
  output << "  \"stronger_score_rate\": " << rate(summary.stronger_score, summary.games)
         << ", \"mean_disc_diff\": " << rate(summary.stronger_disc_diff_sum, summary.games)
         << ",\n";
  output << "  \"stronger_score_total\": " << summary.stronger_score
         << ", \"stronger_disc_diff_sum\": " << summary.stronger_disc_diff_sum << ",\n";
  output << "  \"stronger_move_stats\": ";
  write_side_stats(output, summary.stronger);
  output << ",\n  \"weaker_move_stats\": ";
  write_side_stats(output, summary.weaker);
  output << ",\n  \"opening_pairs\": [\n";
  for (std::size_t index = 0; index < summary.opening_pairs.size(); ++index) {
    const Summary::OpeningPair& pair = summary.opening_pairs[index];
    output << "    {\"opening_id\": \"" << arena::json_escape(pair.opening_id)
           << "\", \"games\": 2, \"valid_games\": " << pair.valid_games
           << ", \"stronger_score_rate\": " << pair.stronger_score / 2.0
           << ", \"stronger_disc_diff_sum\": " << pair.stronger_disc_diff_sum << '}';
    output << (index + 1 == summary.opening_pairs.size() ? "\n" : ",\n");
  }
  output << "  ]\n}\n";
  return output.good();
}

int run(const Args& args) {
  const auto stronger = parse_config(args.stronger_config);
  const auto weaker = parse_config(args.weaker_config);
  if (!stronger.has_value() || !weaker.has_value()) {
    std::cerr << "invalid opponent config\n";
    return 2;
  }
  const auto opening_text = read_text(args.openings);
  if (!opening_text.has_value()) {
    std::cerr << "cannot read openings\n";
    return 2;
  }
  std::string opening_error;
  const auto parsed_openings = arena::parse_openings_file(*opening_text, &opening_error);
  if (!parsed_openings.has_value()) {
    std::cerr << opening_error << '\n';
    return 2;
  }
  auto evaluator = load_evaluator(args.artifact_manifest);
  if (!evaluator.has_value())
    return 2;

  const int opening_count =
      args.opening_limit == 0
          ? static_cast<int>(parsed_openings->size())
          : std::min(args.opening_limit, static_cast<int>(parsed_openings->size()));
  Summary summary;
  summary.opening_pairs.reserve(static_cast<std::size_t>(opening_count));
  for (int index = 0; index < opening_count; ++index) {
    const arena::Opening& opening = (*parsed_openings)[static_cast<std::size_t>(index)];
    const std::uint64_t opening_seed = args.seed ^ fnv1a(opening.id);
    const GameResult stronger_black = play_game(opening, true, *stronger, *weaker, &*evaluator,
                                                opening_seed, &summary.stronger, &summary.weaker);
    const GameResult stronger_white =
        play_game(opening, false, *stronger, *weaker, &*evaluator,
                  opening_seed ^ UINT64_C(0xd1b54a32d192ed03), &summary.stronger, &summary.weaker);
    add_game(stronger_black, &summary);
    add_game(stronger_white, &summary);
    summary.opening_pairs.push_back(Summary::OpeningPair{
        .opening_id = opening.id,
        .valid_games =
            static_cast<int>(stronger_black.valid) + static_cast<int>(stronger_white.valid),
        .stronger_score = stronger_black.stronger_score + stronger_white.stronger_score,
        .stronger_disc_diff_sum =
            stronger_black.stronger_disc_diff + stronger_white.stronger_disc_diff,
    });
  }
  if (!write_report(args, *evaluator, summary, opening_count)) {
    std::cerr << "cannot write report\n";
    return 2;
  }
  std::cout << std::fixed << std::setprecision(6) << "stronger_level=" << args.stronger_level
            << " weaker_level=" << args.weaker_level << " games=" << summary.games
            << " score_rate=" << rate(summary.stronger_score, summary.games)
            << " invalid=" << summary.invalid_games << '\n';
  return summary.invalid_games == 0 ? 0 : 1;
}

} // namespace

int main(int argc, char** argv) {
  const auto args = parse_args(argc, argv);
  return args.has_value() ? run(*args) : 2;
}
