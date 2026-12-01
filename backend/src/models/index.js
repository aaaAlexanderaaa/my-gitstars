const { Sequelize, DataTypes } = require('sequelize');
const config = require('../config/database.js');

const env = process.env.NODE_ENV || 'development';
const dbConfig = config.resolve(env);

const sequelize = new Sequelize(
  {
    ...dbConfig,
    logging: false  // Disable SQL logging for all database operations
  }
);

const User = sequelize.define('User', {
  githubId: {
    type: DataTypes.STRING,
    unique: true
  },
  username: DataTypes.STRING,
  email: DataTypes.STRING,
  avatarUrl: DataTypes.STRING,
  accessToken: DataTypes.STRING
});

const Repo = sequelize.define('Repo', {
  // Not globally unique: the same GitHub repo can be starred by many users.
  // Uniqueness is enforced per user by the (UserId, githubId) index — see
  // migrations/20240320000009-scope-repos-per-user.js.
  githubId: DataTypes.STRING,
  name: DataTypes.STRING,
  fullName: {
    type: DataTypes.STRING,
    field: 'full_name'
  },
  description: DataTypes.TEXT,
  url: DataTypes.STRING,
  customTags: {
    type: DataTypes.ARRAY(DataTypes.STRING),
    defaultValue: [],
    field: 'tags'
  },
  starredAt: {
    type: DataTypes.DATE,
    allowNull: true,
    field: 'starred_at'
  },
  language: DataTypes.STRING,
  owner: DataTypes.STRING,
  topics: {
    type: DataTypes.ARRAY(DataTypes.STRING),
    defaultValue: []
  },
  fork: DataTypes.BOOLEAN,
  forksCount: {
    type: DataTypes.INTEGER,
    field: 'forks_count'
  },
  stargazersCount: {
    type: DataTypes.INTEGER,
    field: 'stargazers_count'
  },
  watchersCount: {
    type: DataTypes.INTEGER,
    field: 'watchers_count'
  },
  defaultBranch: {
    type: DataTypes.STRING,
    field: 'default_branch'
  },
  isTemplate: {
    type: DataTypes.BOOLEAN,
    field: 'is_template'
  },
  archived: DataTypes.BOOLEAN,
  visibility: DataTypes.STRING,
  pushedAt: {
    type: DataTypes.DATE,
    field: 'pushed_at'
  },
  githubCreatedAt: {
    type: DataTypes.DATE,
    field: 'github_created_at'
  },
  githubUpdatedAt: {
    type: DataTypes.DATE,
    field: 'github_updated_at'
  },
  isFollowed: {
    type: DataTypes.BOOLEAN,
    defaultValue: true,
    field: 'is_followed'
  },
  // Release tracking fields
  latestVersion: {
    type: DataTypes.STRING,
    allowNull: true,
    field: 'latest_version'
  },
  currentlyUsedVersion: {
    type: DataTypes.STRING,
    allowNull: true,
    field: 'currently_used_version'
  },
  updateAvailable: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false,
    field: 'update_available'
  },
  hasReleases: {
    type: DataTypes.BOOLEAN,
    defaultValue: false,
    field: 'has_releases'
  },
  releasesLastFetched: {
    type: DataTypes.DATE,
    allowNull: true,
    field: 'releases_last_fetched'
  },
  releasesFetchError: {
    type: DataTypes.TEXT,
    allowNull: true,
    field: 'releases_fetch_error'
  },
  notes: {
    type: DataTypes.TEXT,
    allowNull: true
  }
}, {
  indexes: [
    { unique: true, fields: ['UserId', 'githubId'], name: 'repos_user_id_github_id_unique' }
  ]
});

// Column list Repo.upsert() is allowed to overwrite during a star sync. Anything
// user-owned (tags, notes, the chosen version) is deliberately absent so a sync
// never clobbers it.
const REPO_SYNC_CONFLICT_FIELDS = ['UserId', 'githubId'];

const SyncStatus = sequelize.define('SyncStatus', {
  userId: {
    type: DataTypes.INTEGER,
    references: {
      model: 'Users',
      key: 'id'
    }
  },
  status: {
    type: DataTypes.ENUM('pending', 'in_progress', 'completed', 'failed'),
    defaultValue: 'pending'
  },
  progress: {
    type: DataTypes.FLOAT,
    defaultValue: 0
  },
  error: DataTypes.TEXT
}, {
  tableName: 'SyncStatuses',
  underscored: true
});

const Release = sequelize.define('Release', {
  repoId: {
    type: DataTypes.INTEGER,
    allowNull: false,
    references: {
      model: 'Repos',
      key: 'id'
    }
  },
  githubReleaseId: {
    type: DataTypes.STRING,
    allowNull: false
  },
  tagName: {
    type: DataTypes.STRING,
    allowNull: false
  },
  name: DataTypes.STRING,
  body: DataTypes.TEXT,
  publishedAt: DataTypes.DATE,
  isPrerelease: {
    type: DataTypes.BOOLEAN,
    defaultValue: false
  },
  isDraft: {
    type: DataTypes.BOOLEAN,
    defaultValue: false
  }
});

const TrackedRepo = sequelize.define('TrackedRepo', {
  repo: {
    type: DataTypes.STRING,
    allowNull: false,
    unique: true
  },
  owner: {
    type: DataTypes.STRING,
    allowNull: false
  },
  name: {
    type: DataTypes.STRING,
    allowNull: false
  },
  currentlyUsedVersion: {
    type: DataTypes.STRING,
    allowNull: true,
    field: 'currently_used_version'
  },
  source: {
    type: DataTypes.STRING,
    allowNull: true
  },
  notes: {
    type: DataTypes.TEXT,
    allowNull: true
  },
  customTags: {
    type: DataTypes.ARRAY(DataTypes.STRING),
    allowNull: false,
    defaultValue: [],
    field: 'tags'
  },
  description: {
    type: DataTypes.TEXT,
    allowNull: true
  },
  language: {
    type: DataTypes.STRING,
    allowNull: true
  },
  stargazersCount: {
    type: DataTypes.INTEGER,
    allowNull: true,
    field: 'stargazers_count'
  },
  forksCount: {
    type: DataTypes.INTEGER,
    allowNull: true,
    field: 'forks_count'
  },
  topics: {
    type: DataTypes.ARRAY(DataTypes.STRING),
    allowNull: false,
    defaultValue: []
  },
  hasReleases: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false,
    field: 'has_releases'
  },
  releasesLastFetched: {
    type: DataTypes.DATE,
    allowNull: true,
    field: 'releases_last_fetched'
  },
  releasesFetchError: {
    type: DataTypes.TEXT,
    allowNull: true,
    field: 'releases_fetch_error'
  }
}, {
  tableName: 'TrackedRepos'
});

const TrackedRelease = sequelize.define('TrackedRelease', {
  trackedRepoId: {
    type: DataTypes.INTEGER,
    allowNull: false,
    field: 'tracked_repo_id',
    references: {
      model: 'TrackedRepos',
      key: 'id'
    }
  },
  githubReleaseId: {
    type: DataTypes.STRING,
    allowNull: false,
    field: 'github_release_id'
  },
  tagName: {
    type: DataTypes.STRING,
    allowNull: false,
    field: 'tag_name'
  },
  name: DataTypes.STRING,
  body: DataTypes.TEXT,
  htmlUrl: {
    type: DataTypes.STRING,
    allowNull: true,
    field: 'html_url'
  },
  publishedAt: {
    type: DataTypes.DATE,
    allowNull: true,
    field: 'published_at'
  },
  isPrerelease: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false,
    field: 'is_prerelease'
  },
  isDraft: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false,
    field: 'is_draft'
  }
}, {
  tableName: 'TrackedReleases',
  indexes: [
    { unique: true, fields: ['tracked_repo_id', 'github_release_id'], name: 'tracked_releases_repo_github_id_unique' }
  ]
});

// Define relationships
User.hasMany(Repo);
Repo.belongsTo(User);
User.hasMany(SyncStatus);
SyncStatus.belongsTo(User, { 
  foreignKey: 'userId',
  as: 'user'
});

// Release relationships
Repo.hasMany(Release, { foreignKey: 'repoId' });
Release.belongsTo(Repo, { foreignKey: 'repoId' });

TrackedRepo.hasMany(TrackedRelease, { foreignKey: 'trackedRepoId', as: 'releases' });
TrackedRelease.belongsTo(TrackedRepo, { foreignKey: 'trackedRepoId', as: 'trackedRepo' });

module.exports = {
  sequelize,
  User,
  Repo,
  SyncStatus,
  Release,
  TrackedRepo,
  TrackedRelease,
  REPO_SYNC_CONFLICT_FIELDS
}; 